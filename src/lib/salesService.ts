import { supabase } from './supabase';
import { stockService } from './stockService';
import { getActiveSession } from './treasuryService';
import { AuditService } from './auditService';
import { syncService } from './syncService';
import { authService } from './authService';
import { systemLogService } from './systemLogService';

export interface SearchResult {
  id: string;
  type: 'tutor' | 'child';
  name: string;
  phone?: string;
  childId?: string; 
  childName?: string;
  visitsCount: number;
  enListaNegra?: boolean;
  observaciones?: string;
  whatsapp_verificado?: boolean;
  registeredChildren?: { id: string; name: string; age: number; observations: string; enListaNegra?: boolean }[];
}

export const omniSearch = async (term: string): Promise<SearchResult[]> => {
  if (!term) return [];

  // 1. Preparar búsqueda por ID (UUID range hack)
  const isHex = /^[0-9a-fA-F-]+$/.test(term);
  let idFilter = '';
  if (isHex && term.length >= 4) {
      const cleanHex = term.replace(/-/g, '').toLowerCase();
      if (cleanHex.length <= 32) {
          const minId = cleanHex.padEnd(32, '0').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
          const maxId = cleanHex.padEnd(32, 'f').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
          idFilter = `,and(id.gte.${minId},id.lte.${maxId})`;
      }
  }

  // 1. Búsqueda de Tutores (Nombre, Teléfono o ID)
  const { data: tutors, error: tError } = await supabase
    .from('clientes')
    .select('id, nombre, telefono, visitas_acumuladas, whatsapp_verificado, ninos(id, nombre, edad, observaciones, en_lista_negra)')
    .or(`nombre.ilike.%${term}%,telefono.ilike.%${term}%${idFilter}`);

  // 2. Búsqueda de Niños (Nombre o ID)
  const { data: children, error: cError } = await supabase
    .from('ninos')
    .select('id, nombre, en_lista_negra, observaciones, clientes(id, nombre, telefono, visitas_acumuladas, whatsapp_verificado, ninos(id, nombre, edad, observaciones, en_lista_negra))')
    .or(`nombre.ilike.%${term}%${idFilter}`);

  if (tError || cError) {
    console.error('Search error:', tError || cError);
    return [];
  }

  const results: SearchResult[] = [];
  
  // Procesar Tutores
  tutors?.forEach(t => {
    results.push({
      id: t.id,
      type: 'tutor',
      name: t.nombre,
      phone: t.telefono,
      visitsCount: t.visitas_acumuladas || 0,
      whatsapp_verificado: t.whatsapp_verificado || false,
      registeredChildren: t.ninos?.map((n: any) => ({ 
          id: n.id, 
          name: n.nombre || '', 
          age: n.edad || 0, 
          observations: n.observaciones || '',
          enListaNegra: n.en_lista_negra || false
      })) || []
    });
  });

  // Los resultados ya vienen filtrados por ID en la consulta principal
  const allChildren = children || [];
  const uniqueChildren = Array.from(new Map(allChildren.map(c => [c.id, c])).values());

  uniqueChildren.forEach((c: any) => {
    results.push({
      id: c.clientes?.id || '', // ID del tutor
      type: 'child',
      name: c.clientes?.nombre || 'Desconocido', // Nombre del tutor
      childId: c.id, // ID del niño
      childName: c.nombre, // Nombre del niño
      phone: c.clientes?.telefono,
      visitsCount: c.clientes?.visitas_acumuladas || 0,
      whatsapp_verificado: c.clientes?.whatsapp_verificado || false,
      enListaNegra: c.en_lista_negra,
      observaciones: c.observaciones,
      registeredChildren: c.clientes?.ninos?.map((n: any) => ({ 
          id: n.id, 
          name: n.nombre || '', 
          age: n.edad || 0, 
          observations: n.observaciones || '',
          enListaNegra: n.en_lista_negra || false
      })) || []
    });
  });

  return results;
};

export const registerFullEntry = async (data: {
  customer: { id?: string; name: string; phone: string; email?: string };
  children: { id?: string; name: string; age: number; packageId: string; area: string; duration: number; previousEndTime?: string }[];
  accessories: { id: string; name: string; quantity: number }[];
  paymentMethod: string;
  voucherFolio?: string;
  total: number;
  staffEmail?: string;
  isReentry?: boolean;
}, isSync = false, originalTimestamp?: number) => {
  const formatOfflineResponse = async (localId: number) => ({
    success: true,
    isOffline: true,
    transaction: {
      id: `OFFLINE-${localId}-${Date.now()}`,
      customer: data.customer?.name || 'Cliente Offline',
      phone: data.customer?.phone || '',
      total: data.total || 0,
      children: data.children.map(c => ({
        name: c.name,
        package: c.packageId,
        area: c.area,
        duration: c.duration,
        startTime: new Date(),
        endTime: new Date(Date.now() + c.duration * 60000)
      })),
      accessories: data.accessories
    }
  });

  // Check network before even trying
  if (!navigator.onLine && !isSync) {
    const localId = await syncService.enqueue('sale', data);
    return formatOfflineResponse(localId);
  }

  let createdTransactionId: string | null = null;

  try {
    // 1. Get or Create Customer
    const allPhones = data.customer?.phone || (data as any).clientId;
    if (!allPhones) {
        const error = new Error('Se requiere teléfono del cliente');
        (error as any).isValidationError = true;
        throw error;
    }

    // Separar teléfono principal (para búsqueda) del string completo (para almacenar)
    const primaryPhone = allPhones.split(',')[0].trim();

    let { data: customer, error: cError } = await supabase
      .from('clientes')
      .select('id, visitas_acumuladas')
      .eq('telefono', primaryPhone)
      .single();

    if (cError && cError.code !== 'PGRST116') throw cError;

    let customerId: string;

    if (data.customer?.id) {
      // Cliente conocido: actualizar datos si cambiaron (sin crear duplicado)
      customerId = data.customer.id;
      await supabase.from('clientes').update({
        nombre: data.customer.name,
        telefono: allPhones
      }).eq('id', customerId);
    } else {
      // Cliente nuevo o búsqueda por teléfono
      let { data: customer, error: cError } = await supabase
        .from('clientes')
        .select('id, visitas_acumuladas')
        .eq('telefono', primaryPhone)
        .single();

      if (cError && cError.code !== 'PGRST116') throw cError;

      if (!customer) {
        if (!data.customer?.name) {
            const error = new Error('Datos de cliente incompletos para registro nuevo');
            (error as any).isValidationError = true;
            throw error;
        }
        const { data: newCustomer, error: createError } = await supabase
          .from('clientes')
          .insert({
            nombre: data.customer.name,
            telefono: allPhones,
            email: data.customer.email
          })
          .select().single();
        if (createError || !newCustomer) throw createError || new Error('Error al crear el cliente');
        customer = newCustomer;
      } else if (allPhones !== primaryPhone) {
        // Cliente existente: actualizar teléfonos si se agregaron secundarios
        await supabase.from('clientes').update({ telefono: allPhones }).eq('id', (customer as any).id);
      }
      customerId = (customer as any).id;
    }

    // 2. Create Transaction vinculada al Arqueo Activo
    const activeSession = await getActiveSession();
    
    if (!activeSession && !isSync) {
        const error = new Error('No hay una sesión de caja abierta. Debe abrir turno para procesar ventas.');
        (error as any).isValidationError = true;
        throw error;
    }

    const duration = (data as any).children?.[0]?.duration || 60;
    const now = new Date();
    const endTime = new Date(now.getTime() + duration * 60000);

    const { data: transaction, error: tError } = await supabase
      .from('transacciones')
      .insert({
        cliente_id: customerId,
        total: data.total || 0,
        metodo_pago: (data.paymentMethod === 'tarjeta' && data.voucherFolio) ? `${data.paymentMethod} (Folio: ${data.voucherFolio})` : data.paymentMethod,
        arqueo_id: activeSession?.id || (isSync ? null : undefined), // Evitar nulls accidentales
        es_privado: (data as any).esPrivado || false,
        paquete_id: (data as any).paquete_id || ((data as any).esPrivado ? (data as any).children?.[0]?.packageId : null),
        event_start_time: (data as any).esPrivado && data.children.length > 0 ? now.toISOString() : null,
        event_end_time: (data as any).esPrivado && data.children.length > 0 ? endTime.toISOString() : null,
        limite_invitados: (data as any).limite_invitados || 0
      })
      .select().single();

    if (tError || !transaction) throw tError || new Error('Error al crear la transacción');
    createdTransactionId = transaction.id;

    AuditService.log({
      accion: 'VENTAS' as any,
      modulo: 'VENTAS',
      descripcion: `Venta registrada por $ ${data.total} (Folio: ${transaction.id.substring(0,8)})`,
      metadatos: { transaction_id: transaction.id, arqueo_id: transaction.arqueo_id }
    }).catch(e => console.warn('Non-blocking audit log error:', e));

    // 3. Process Children and Sessions
    const isUUID = (str?: string) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
    const registeredChildrenDetails = [];
    const sessionsToInsert: any[] = [];
    const childrenToClosePreviousSession: string[] = [];

    for (const childInfo of data.children) {
      let childId: string;

      if (childInfo.id && isUUID(childInfo.id)) {
        // Niño conocido: actualizar nombre/edad si cambiaron (sin crear duplicado)
        childId = childInfo.id;
        await supabase.from('ninos').update({
          nombre: childInfo.name,
          edad: childInfo.age
        }).eq('id', childId);
      } else {
        // Niño nuevo: buscar por nombre dentro del cliente o crear
        let { data: child, error: childFetchError } = await supabase
          .from('ninos')
          .select('id')
          .eq('nombre', childInfo.name)
          .eq('cliente_id', customerId)
          .single();

        if (childFetchError && childFetchError.code !== 'PGRST116') throw childFetchError;

        if (!child) {
          const { data: newChild, error: childCreateError } = await supabase
            .from('ninos')
            .insert({
              nombre: childInfo.name,
              edad: childInfo.age,
              cliente_id: customerId
            })
            .select().single();
          if (childCreateError || !newChild) throw childCreateError || new Error('Error al crear el niño');
          child = newChild;
        }
        childId = (child as any).id;
      }
      let startTime = originalTimestamp ? new Date(originalTimestamp) : new Date();
      
      // Lógica de Reingreso con Exceso de Tiempo:
      if (childInfo.previousEndTime) {
          const prevEnd = new Date(childInfo.previousEndTime);
          const now = new Date();
          const isSameDay = prevEnd.toDateString() === now.toDateString();
          const hoursDiff = (now.getTime() - prevEnd.getTime()) / (1000 * 60 * 60);

          if (isSameDay && hoursDiff < 12) {
              startTime = prevEnd;
          }
      }

      const endTime = new Date(startTime.getTime() + childInfo.duration * 60000);

      // Guardar detalle para el retorno
      registeredChildrenDetails.push({
        id: childId,
        name: childInfo.name,
        package: childInfo.packageId,
        area: childInfo.area,
        duration: childInfo.duration,
        startTime: startTime,
        endTime: endTime
      });

      childrenToClosePreviousSession.push(childId);

      sessionsToInsert.push({
        transaccion_id: transaction.id,
        nino_id: childId,
        paquete_id: childInfo.packageId,
        hora_inicio: startTime.toISOString(),
        hora_fin: endTime.toISOString(),
        area_actual: childInfo.area,
        estado: 'activo'
      });
    }

    // Cerrar sesiones anteriores en paralelo (1 sola query)
    if (childrenToClosePreviousSession.length > 0) {
      await supabase
        .from('sesiones')
        .update({ estado: 'finalizado' })
        .in('nino_id', childrenToClosePreviousSession)
        .eq('estado', 'activo');
    }

    // Inserción por lote (Batch Insert) de todas las sesiones en 1 sola query
    if (sessionsToInsert.length > 0) {
      const { error: sError } = await supabase
        .from('sesiones')
        .insert(sessionsToInsert);
      if (sError) throw sError;
    }

    // 4. Process Accessories and Stock (con usuario pre-cargado para evitar llamadas a auth en bucle)
    const cachedUser = authService.getMemoryProfile() || (() => {
        try {
            const raw = localStorage.getItem('cached_user_profile');
            return raw ? JSON.parse(raw) : null;
        } catch { return null; }
    })();

    const stockUserMeta = cachedUser ? {
        nombre: cachedUser.nombre_completo || cachedUser.email?.split('@')[0] || 'Cajero',
        email: cachedUser.email || 'cajero@mundodepekes.com',
        rol: cachedUser.role || 'cajero'
    } : undefined;

    if (data.accessories.length > 0) {
        await Promise.all(
            data.accessories.map(acc => stockService.recordMovement(
                acc.id, 
                acc.quantity, 
                'salida', 
                `Venta Transacción ID: ${transaction.id}`,
                false,
                stockUserMeta
            ))
        );
    }

    // 5. Update Loyalty en segundo plano no bloqueante (actualización directa en clientes)
    if (!data.isReentry && customerId) {
        (async () => {
            try {
                const currentVisits = (customer as any)?.visitas_acumuladas || 0;
                await supabase
                    .from('clientes')
                    .update({ visitas_acumuladas: currentVisits + 1 })
                    .eq('id', customerId);
            } catch (err) {
                console.warn('Error actualizando visitas acumuladas:', err);
            }
        })();
    }

    // 6. Auto-confirmar órdenes en espera (preventas) asociadas al cliente o teléfono recién ingresado
    try {
        const explicitPresaleId = (data as any).presaleId;
        if (explicitPresaleId) {
            await supabase
                .from('preventas')
                .update({ estado: 'confirmada' })
                .eq('id', explicitPresaleId);
        }

        const digits = (primaryPhone || '').replace(/\D/g, '');
        const phone10 = digits.length >= 10 ? digits.slice(-10) : digits;
        const tutorNameNorm = (data.customer?.name || '').trim().toLowerCase();

        const { data: pendingList } = await supabase
            .from('preventas')
            .select('id, tutor_nombre, tutor_telefono')
            .eq('estado', 'pendiente');

        if (pendingList && pendingList.length > 0) {
            const matchingIds = pendingList
                .filter((p: any) => {
                    const pDigits = (p.tutor_telefono || '').replace(/\D/g, '');
                    const pPhone10 = pDigits.length >= 10 ? pDigits.slice(-10) : pDigits;
                    const pNameNorm = (p.tutor_nombre || '').trim().toLowerCase();
                    if (phone10 && pPhone10 && phone10.length === 10 && phone10 === pPhone10) return true;
                    if (tutorNameNorm && pNameNorm && tutorNameNorm === pNameNorm) return true;
                    return false;
                })
                .map((p: any) => p.id);

            if (matchingIds.length > 0) {
                await supabase
                    .from('preventas')
                    .update({ estado: 'confirmada' })
                    .in('id', matchingIds);
            }
        }
    } catch (err) {
        console.warn('Error auto-confirmando preventas asociadas:', err);
    }

    return { 
      success: true, 
      transaction: {
        ...transaction,
        customer: data.customer?.name || 'Cliente',
        phone: data.customer?.phone || primaryPhone,
        children: registeredChildrenDetails
      }
    };
  } catch (err: any) {
    if (createdTransactionId) {
      try {
        await supabase.from('transacciones').delete().eq('id', createdTransactionId);
        console.warn(`🔄 Rollback preventivo: Transacción ${createdTransactionId} eliminada por fallo en sesiones.`);
      } catch (rbErr) {
        console.error('Error al revertir transacción:', rbErr);
      }
    }

    if (isSync || err.isValidationError) {
        throw err; // Re-lanzamos si es validación o si ya estamos sincronizando
    }
    console.warn('⚠️ Error de red. Guardando en cola offline:', err);
    systemLogService.log({
      severity: 'WARN',
      category: 'SYNC',
      module: 'SalesService',
      message: `Venta de entrada enviada a cola offline por fallo de red: ${err?.message || 'Error'}`,
      stack: err?.stack || null,
      context: { total: data.total, paymentMethod: data.paymentMethod, childrenCount: data.children?.length || 0, rolledBackTx: createdTransactionId },
    });
    const localId = await syncService.enqueue('sale', data);
    return formatOfflineResponse(localId);
  }
};

export const getCustomerByPhone = async (phone: string) => {
    const { data, error } = await supabase.from('clientes').select('*').eq('telefono', phone).single();
    if (error && error.code !== 'PGRST116') throw error;
    return data;
};

export const getBlacklistedChildren = async () => {
    const { data, error } = await supabase.from('ninos').select('id, nombre, observaciones, clientes(nombre, telefono)').eq('en_lista_negra', true);
    return error ? [] : data;
};

export const updateChildStatus = async (id: string, enListaNegra: boolean) => {
    const { error } = await supabase.from('ninos').update({ en_lista_negra: enListaNegra }).eq('id', id);
    if (error) throw error;
    return true;
};

export const registerInventorySale = async (data: {
  customer?: { name: string; phone: string };
  items: { id: string; name: string; quantity: number; price: number }[];
  paymentMethod: string;
  voucherFolio?: string;
  total: number;
}, isSync = false) => {
  if (!navigator.onLine && !isSync) {
    const localId = await syncService.enqueue('inventory_sale', data);
    return { success: true, isOffline: true, localId };
  }

  try {
    const activeSession = isSync ? null : await getActiveSession();
    
    if (!activeSession && !isSync) {
        throw new Error('No hay una sesión de caja abierta.');
    }

    let customerId = null;
    if (data.customer?.phone) {
        const { data: existing } = await supabase.from('clientes').select('id').eq('telefono', data.customer.phone).maybeSingle();
        if (existing) {
            customerId = existing.id;
        } else if (data.customer.name) {
            const { data: newCust } = await supabase.from('clientes').insert({ nombre: data.customer.name, telefono: data.customer.phone }).select('id').single();
            customerId = newCust?.id;
        }
    }

    const { data: transaction, error: tError } = await supabase
      .from('transacciones')
      .insert({
        cliente_id: customerId,
        total: data.total,
        metodo_pago: (data.paymentMethod === 'tarjeta' && data.voucherFolio) ? `${data.paymentMethod} (Folio: ${data.voucherFolio})` : data.paymentMethod,
        arqueo_id: activeSession?.id || (isSync ? null : undefined)
      })
      .select().single();

    if (tError || !transaction) throw tError;

    for (const item of data.items) {
      await stockService.recordMovement(
        item.id,
        item.quantity,
        'salida',
        `Venta Directa POS - Folio: ${transaction.id.substring(0,8)}`,
        true // we pass isSync true because we take care of it here
      );
    }

    await AuditService.log({
        accion: 'VENTAS' as any,
        modulo: 'VENTAS',
        descripcion: `Venta directa de inventario por $ ${data.total}`,
        metadatos: { transaction_id: transaction.id, items: data.items.length }
    });

    return { success: true, transaction };
  } catch (err) {
    if (isSync) throw err;
    console.error('Inventory Sale Error. Saving offline:', err);
    systemLogService.log({
      severity: 'WARN',
      category: 'SYNC',
      module: 'SalesService',
      message: `Venta de inventario enviada a cola offline: ${(err as any)?.message || 'Error'}`,
      stack: (err as any)?.stack || null,
      context: { total: data.total, paymentMethod: data.paymentMethod, itemsCount: data.items?.length || 0 },
    });
    const localId = await syncService.enqueue('inventory_sale', data);
    return { success: true, isOffline: true, localId };
  }
};

export const mergeCustomers = async (sourceId: string, destinationId: string): Promise<{ success: boolean; error?: any }> => {
  try {
    // 1. Transfer children (ninos)
    const { error: errorNinos } = await supabase
      .from('ninos')
      .update({ cliente_id: destinationId })
      .eq('cliente_id', sourceId);
      
    if (errorNinos) throw errorNinos;

    // 2. Transfer transactions (transacciones)
    const { error: errorTrans } = await supabase
      .from('transacciones')
      .update({ cliente_id: destinationId })
      .eq('cliente_id', sourceId);

    if (errorTrans) throw errorTrans;

    // 3. Transfer presales (preventas)
    const { error: errorPrev } = await supabase
      .from('preventas')
      .update({ cliente_id: destinationId })
      .eq('cliente_id', sourceId);

    if (errorPrev) throw errorPrev;

    // 4. Sum up visits from source to destination
    const { data: sourceCust, error: sErr } = await supabase.from('clientes').select('visitas_acumuladas, nombre').eq('id', sourceId).single();
    const { data: destCust, error: dErr } = await supabase.from('clientes').select('visitas_acumuladas, nombre').eq('id', destinationId).single();
    
    if (sErr || dErr) throw (sErr || dErr);

    const newVisits = (sourceCust?.visitas_acumuladas || 0) + (destCust?.visitas_acumuladas || 0);
    const { error: updateCustErr } = await supabase
      .from('clientes')
      .update({ visitas_acumuladas: newVisits })
      .eq('id', destinationId);
      
    if (updateCustErr) throw updateCustErr;

    // 5. Delete source customer
    const { error: errorDelete } = await supabase
      .from('clientes')
      .delete()
      .eq('id', sourceId);

    if (errorDelete) throw errorDelete;

    // 6. Log audit event
    await AuditService.log({
      accion: 'ANULACION',
      modulo: 'ADMIN',
      descripcion: `Fusión de cliente: Se fusionó el cliente "${sourceCust?.nombre}" (ID: ${sourceId.substring(0,8)}) en "${destCust?.nombre}" (ID: ${destinationId.substring(0,8)}).`,
      metadatos: { sourceId, destinationId, sourceName: sourceCust?.nombre, destName: destCust?.nombre }
    });

    return { success: true };
  } catch (err: any) {
    console.error('Error merging customers:', err);
    return { success: false, error: err };
  }
};

