import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Faltan las credenciales de Supabase en el archivo .env');
}

const isTrainingMode = () => localStorage.getItem('modo_entrenamiento') === 'true';

const REQUEST_TIMEOUT_MS = 9000;

/**
 * Fetch con AbortController real para evitar peticiones HTTP colgadas que saturen el pool de PostgREST.
 */
export const fetchWithTimeout: typeof fetch = async (input, init) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const startedAt = performance.now();
  const targetUrl = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
  const isSystemLogReq = targetUrl.includes('/system_logs');

  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    if (!isSystemLogReq && response.status >= 500) {
      const durationMs = Math.round(performance.now() - startedAt);
      const cleanPath = targetUrl.split('?')[0].replace(supabaseUrl, '');
      import('./systemLogService').then(({ systemLogService }) => {
        systemLogService.log({
          severity: 'ERROR',
          category: 'SUPABASE',
          module: 'fetchWithTimeout',
          message: `HTTP ${response.status} en ${cleanPath || targetUrl} (${durationMs} ms)`,
          context: { status: response.status, path: cleanPath, method: init?.method || 'GET', durationMs },
        });
      }).catch(() => {});
    }
    return response;
  } catch (err: any) {
    if (!isSystemLogReq) {
      const durationMs = Math.round(performance.now() - startedAt);
      const cleanPath = targetUrl.split('?')[0].replace(supabaseUrl, '');
      const isTimeout = err?.name === 'AbortError';
      import('./systemLogService').then(({ systemLogService }) => {
        systemLogService.log({
          severity: isTimeout ? 'WARN' : 'ERROR',
          category: 'NETWORK',
          module: 'fetchWithTimeout',
          message: isTimeout
            ? `Timeout (${durationMs} ms) en ${cleanPath || targetUrl}`
            : `Error de red en ${cleanPath || targetUrl}: ${err?.message || 'Error'}`,
          stack: err?.stack || null,
          context: { path: cleanPath, method: init?.method || 'GET', durationMs, name: err?.name },
        });
      }).catch(() => {});
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
};

const rawSupabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: {
    fetch: fetchWithTimeout,
  },
});

// Emulador de base de datos en LocalStorage para el Modo Entrenamiento (Pruebas del Admin)
const proxySupabaseFrom = (table: string) => {
  if (!isTrainingMode()) {
    return rawSupabase.from(table);
  }

  const getMockRows = (): any[] => {
    const val = localStorage.getItem(`mock_db_${table}`);
    return val ? JSON.parse(val) : [];
  };

  const setMockRows = (rows: any[]) => {
    localStorage.setItem(`mock_db_${table}`, JSON.stringify(rows));
  };

  let queryAction: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  let insertData: any = null;
  let updateData: any = null;
  const filters: { type: string; field: string; val: any }[] = [];
  let limitVal: number | null = null;
  let orderVal: { field: string; ascending: boolean } | null = null;
  let singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  const builder = {
    insert: (data: any) => {
      queryAction = 'insert';
      insertData = data;
      return builder;
    },
    update: (data: any) => {
      queryAction = 'update';
      updateData = data;
      return builder;
    },
    upsert: (data: any) => {
      queryAction = 'upsert';
      insertData = data;
      return builder;
    },
    delete: () => {
      queryAction = 'delete';
      return builder;
    },
    select: () => {
      return builder;
    },
    eq: (field: string, val: any) => {
      filters.push({ type: 'eq', field, val });
      return builder;
    },
    neq: (field: string, val: any) => {
      filters.push({ type: 'neq', field, val });
      return builder;
    },
    in: (field: string, val: any[]) => {
      filters.push({ type: 'in', field, val });
      return builder;
    },
    gte: (field: string, val: any) => {
      filters.push({ type: 'gte', field, val });
      return builder;
    },
    lte: (field: string, val: any) => {
      filters.push({ type: 'lte', field, val });
      return builder;
    },
    gt: (field: string, val: any) => {
      filters.push({ type: 'gt', field, val });
      return builder;
    },
    lt: (field: string, val: any) => {
      filters.push({ type: 'lt', field, val });
      return builder;
    },
    or: (_filterStr?: string) => builder,
    ilike: (field: string, pattern: string) => {
      filters.push({ type: 'ilike', field, val: pattern });
      return builder;
    },
    contains: (field: string, val: any) => {
      filters.push({ type: 'contains', field, val });
      return builder;
    },
    is: (field: string, val: any) => {
      filters.push({ type: 'eq', field, val });
      return builder;
    },
    order: (field: string, options?: { ascending?: boolean }) => {
      orderVal = { field, ascending: options?.ascending !== false };
      return builder;
    },
    limit: (val: number) => {
      limitVal = val;
      return builder;
    },
    single: () => {
      singleMode = 'single';
      return builder;
    },
    maybeSingle: () => {
      singleMode = 'maybeSingle';
      return builder;
    },
    
    then: async (onfulfilled: any) => {
      try {
        let resultData: any = [];
        
        if (queryAction === 'select') {
          const mockRows = getMockRows();
          if (mockRows.length === 0 && ['paquetes', 'inventario', 'config_sistema'].includes(table)) {
            // Si la tabla de configuración está vacía en local, leemos del Supabase real (modo lectura)
            const { data, error } = await rawSupabase.from(table).select('*');
            if (!error && data) {
              resultData = data;
            }
          } else {
            resultData = mockRows;
          }
          
          // Aplicar filtros simulados
          filters.forEach(f => {
            if (f.type === 'eq') {
              resultData = resultData.filter((r: any) => r[f.field] === f.val);
            } else if (f.type === 'neq') {
              resultData = resultData.filter((r: any) => r[f.field] !== f.val);
            } else if (f.type === 'in') {
              resultData = resultData.filter((r: any) => Array.isArray(f.val) && f.val.includes(r[f.field]));
            } else if (f.type === 'gte') {
              if (f.val !== undefined && f.val !== null) {
                resultData = resultData.filter((r: any) => r[f.field] != null && r[f.field] >= f.val);
              }
            } else if (f.type === 'lte') {
              if (f.val !== undefined && f.val !== null) {
                resultData = resultData.filter((r: any) => r[f.field] != null && r[f.field] <= f.val);
              }
            }
          });

          // Aplicar orden simulado
          if (orderVal) {
            const { field, ascending } = orderVal;
            resultData.sort((a: any, b: any) => {
              if (a[field] < b[field]) return ascending ? -1 : 1;
              if (a[field] > b[field]) return ascending ? 1 : -1;
              return 0;
            });
          }

          // Aplicar límite simulado
          if (limitVal !== null) {
            resultData = resultData.slice(0, limitVal);
          }

          if (singleMode === 'single' || singleMode === 'maybeSingle') {
            resultData = resultData[0] ?? null;
          }
        }
        
        else if (queryAction === 'insert' || queryAction === 'upsert') {
          const mockRows = getMockRows();
          const itemsToInsert = Array.isArray(insertData) ? insertData : [insertData];
          
          const insertedItems = itemsToInsert.map(item => {
            const newItem = {
              id: item.id || `mock-uuid-${Math.random().toString(36).substr(2, 9)}`,
              created_at: new Date().toISOString(),
              ...(table === 'transacciones' ? { fecha: new Date().toISOString(), estado: 'pagado' } : {}),
              ...(table === 'arqueos_caja' ? { fecha_apertura: new Date().toISOString() } : {}),
              ...item
            };
            
            if (queryAction === 'upsert') {
              const idx = mockRows.findIndex(r => r.id === newItem.id);
              if (idx !== -1) {
                mockRows[idx] = { ...mockRows[idx], ...newItem };
                return mockRows[idx];
              }
            }
            
            mockRows.push(newItem);
            return newItem;
          });
          
          setMockRows(mockRows);
          resultData = Array.isArray(insertData) ? insertedItems : insertedItems[0];
        }
        
        else if (queryAction === 'update') {
          let mockRows = getMockRows();
          
          if (mockRows.length === 0 && ['paquetes', 'inventario', 'config_sistema'].includes(table)) {
            const { data, error } = await rawSupabase.from(table).select('*');
            if (!error && data) {
              mockRows = data;
            }
          }
          
          const updatedRows: any[] = [];
          mockRows = mockRows.map(r => {
            let matches = true;
            filters.forEach(f => {
              if (f.type === 'eq' && r[f.field] !== f.val) matches = false;
              if (f.type === 'neq' && r[f.field] === f.val) matches = false;
            });
            
            if (matches) {
              const updated = { ...r, ...updateData };
              updatedRows.push(updated);
              return updated;
            }
            return r;
          });
          
          setMockRows(mockRows);
          if (singleMode === 'single' || singleMode === 'maybeSingle') {
            resultData = updatedRows[0] ?? null;
          } else {
            resultData = updatedRows;
          }
        }
        
        else if (queryAction === 'delete') {
          let mockRows = getMockRows();
          
          if (mockRows.length === 0 && ['paquetes', 'inventario', 'config_sistema'].includes(table)) {
            const { data, error } = await rawSupabase.from(table).select('*');
            if (!error && data) {
              mockRows = data;
            }
          }
          const remaining: any[] = [];
          const deleted: any[] = [];
          
          mockRows.forEach(r => {
            let matches = true;
            filters.forEach(f => {
              if (f.type === 'eq' && r[f.field] !== f.val) matches = false;
              if (f.type === 'neq' && r[f.field] === f.val) matches = false;
            });
            
            if (matches) {
              deleted.push(r);
            } else {
              remaining.push(r);
            }
          });
          
          setMockRows(remaining);
          resultData = deleted;
        }

        const mockResponse = {
          data: resultData,
          error: null,
          count: null,
          status: 200,
          statusText: "OK"
        };
        
        return onfulfilled(mockResponse);
      } catch (err: any) {
        console.error("Error in mock database:", err);
        return onfulfilled({ data: null, error: err });
      }
    },
    
    catch: (_onrejected?: any) => {
      return Promise.resolve();
    }
  };

  return builder;
};

// Crear proxy del cliente supabase para interceptar el método .from
export const supabase = new Proxy(rawSupabase, {
  get(target, prop, receiver) {
    if (prop === 'from') {
      return proxySupabaseFrom;
    }
    return Reflect.get(target, prop, receiver);
  }
});

