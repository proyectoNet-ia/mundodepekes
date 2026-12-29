import React, { useState, useEffect, useCallback } from 'react';
import { type UserProfile } from '../../lib/authService';
import { supabase } from '../../lib/supabase';
import { getPackages, type Package } from '../../lib/packageService';
import { createInternalPresale, getPendingPresales, type Presale, type PresaleChild } from '../../lib/presaleService';
import { useToast } from '../../components/Toast';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faClipboardList,
  faSearch,
  faUserPlus,
  faChild,
  faPlus,
  faCheck,
  faTrash,
  faSpinner,
  faPhone,
  faPaperPlane,
  faClock,
  faArrowLeft,
} from '@fortawesome/free-solid-svg-icons';

interface QuickPresaleProps {
  user: UserProfile;
  onCancel: () => void;
}

interface TutorChildRow {
  id: string;
  nombre: string;
  edad: number;
  en_lista_negra?: boolean;
}

interface TutorResult {
  id: string;
  nombre: string;
  telefono: string;
  email?: string;
  visitas_acumuladas?: number;
  ninos: TutorChildRow[];
}

interface SelectedChildDraft {
  key: string;
  nombre: string;
  edad: number;
  paquete_id: string;
  isNew?: boolean;
}

const formatDisplayPhone = (rawPhone?: string): string => {
  if (!rawPhone) return 'Sin teléfono';
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) {
    const p = digits.slice(2);
    return `+52 (${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return rawPhone;
};

export const QuickPresale: React.FC<QuickPresaleProps> = ({ user, onCancel }) => {
  const { showToast } = useToast();

  // Catálogo y cola en vivo
  const [packages, setPackages] = useState<Package[]>([]);
  const [pendingQueue, setPendingQueue] = useState<Presale[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(false);

  // Búsqueda de tutor
  const [searchTerm, setSearchTerm] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<TutorResult[]>([]);

  // Orden actual
  const [selectedTutor, setSelectedTutor] = useState<TutorResult | null>(null);
  const [isNewClient, setIsNewClient] = useState(false);
  const [newTutorName, setNewTutorName] = useState('');
  const [newTutorPhone, setNewTutorPhone] = useState('');
  const [selectedChildren, setSelectedChildren] = useState<SelectedChildDraft[]>([]);

  // Agregar niño extra / invitado
  const [newChildName, setNewChildName] = useState('');
  const [newChildAge, setNewChildAge] = useState<string>('5');

  // Envío y confirmación
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<Presale | null>(null);

  const loadQueue = useCallback(async () => {
    setLoadingQueue(true);
    try {
      const list = await getPendingPresales();
      setPendingQueue(list);
    } catch (err) {
      console.error('Error al cargar cola de preventas:', err);
    } finally {
      setLoadingQueue(false);
    }
  }, []);

  useEffect(() => {
    getPackages()
      .then((pkgs) => setPackages(pkgs.filter((p) => !p.es_privado && p.activo !== false)))
      .catch((err) => {
        console.error('Error cargando paquetes:', err);
        showToast('No se pudieron cargar los paquetes', 'error');
      });
    loadQueue();
  }, [loadQueue, showToast]);

  // Suscripción en tiempo real a preventas (sin polling)
  useEffect(() => {
    const channel = supabase
      .channel('quick-presale-queue')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'preventas' }, () => {
        loadQueue();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadQueue]);

  // Búsqueda multipalabra de tutores registrados
  useEffect(() => {
    const term = searchTerm.trim();
    if (!term) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const words = term.split(/\s+/).filter(Boolean);
        let q = supabase
          .from('clientes')
          .select('id, nombre, telefono, email, visitas_acumuladas, ninos(id, nombre, edad, en_lista_negra)')
          .order('nombre')
          .limit(12);

        if (words.length === 1) {
          q = q.or(`nombre.ilike.%${words[0]}%,telefono.ilike.%${words[0]}%`);
        } else {
          words.forEach((w) => {
            q = q.ilike('nombre', `%${w}%`);
          });
        }

        const { data, error } = await q;
        if (error) {
          console.error('Error buscando tutores:', error);
          setSearchResults([]);
          return;
        }
        setSearchResults((data || []) as TutorResult[]);
      } finally {
        setIsSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  const defaultPackageId = packages[0]?.id || '';

  const handleSelectTutor = (tutor: TutorResult) => {
    setSelectedTutor(tutor);
    setIsNewClient(false);
    setSelectedChildren([]);
    setNewChildName('');
    setNewChildAge('5');
  };

  const handleStartNewClient = () => {
    setSelectedTutor(null);
    setIsNewClient(true);
    setNewTutorName(searchTerm.trim());
    setNewTutorPhone('');
    setSelectedChildren([]);
    setNewChildName('');
    setNewChildAge('5');
  };

  const handleResetOrder = () => {
    setSelectedTutor(null);
    setIsNewClient(false);
    setNewTutorName('');
    setNewTutorPhone('');
    setSelectedChildren([]);
    setNewChildName('');
    setNewChildAge('5');
    setSearchTerm('');
    setSearchResults([]);
    setCreatedOrder(null);
  };

  const toggleRegisteredChild = (kid: TutorChildRow) => {
    if (kid.en_lista_negra) {
      showToast(`${kid.nombre} está en Lista Negra. Requiere autorización en caja.`, 'warning');
      return;
    }
    setSelectedChildren((prev) => {
      const exists = prev.some((c) => c.key === kid.id);
      if (exists) return prev.filter((c) => c.key !== kid.id);
      return [
        ...prev,
        {
          key: kid.id,
          nombre: kid.nombre,
          edad: kid.edad || 0,
          paquete_id: defaultPackageId,
        },
      ];
    });
  };

  const handleAddExtraChild = () => {
    const cleanName = newChildName.trim();
    if (!cleanName) {
      showToast('Escribe el nombre del niño(a)', 'warning');
      return;
    }
    const ageNum = Math.max(0, Math.min(17, parseInt(newChildAge, 10) || 0));
    setSelectedChildren((prev) => [
      ...prev,
      {
        key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        nombre: cleanName,
        edad: ageNum,
        paquete_id: defaultPackageId,
        isNew: true,
      },
    ]);
    setNewChildName('');
    setNewChildAge('5');
  };

  const updateChildPackage = (key: string, paqueteId: string) => {
    setSelectedChildren((prev) => prev.map((c) => (c.key === key ? { ...c, paquete_id: paqueteId } : c)));
  };

  const removeSelectedChild = (key: string) => {
    setSelectedChildren((prev) => prev.filter((c) => c.key !== key));
  };

  const getPackageById = (id: string) => packages.find((p) => p.id === id);

  const totalEstimado = selectedChildren.reduce((sum, c) => {
    const pkg = getPackageById(c.paquete_id);
    return sum + (pkg ? Number(pkg.precio) : 0);
  }, 0);

  const handleSubmitOrder = async () => {
    const tutorNombre = isNewClient ? newTutorName.trim() : selectedTutor?.nombre || '';
    const tutorTelefono = isNewClient
      ? newTutorPhone.replace(/\D/g, '').slice(0, 10)
      : selectedTutor?.telefono || '';

    if (!tutorNombre) {
      showToast('Selecciona un tutor o ingresa el nombre del cliente', 'warning');
      return;
    }
    if (isNewClient && tutorTelefono.length < 10) {
      showToast('Ingresa un teléfono válido de 10 dígitos', 'warning');
      return;
    }
    if (selectedChildren.length === 0) {
      showToast('Agrega al menos un niño a la orden', 'warning');
      return;
    }

    const ninosPayload: PresaleChild[] = [];
    for (const c of selectedChildren) {
      const pkg = getPackageById(c.paquete_id);
      if (!pkg) {
        showToast(`Selecciona un paquete válido para ${c.nombre}`, 'warning');
        return;
      }
      ninosPayload.push({
        nombre: c.nombre,
        edad: c.edad,
        paquete_id: pkg.id,
        paquete_nombre: pkg.nombre,
        area: pkg.area,
        duracion_minutos: pkg.duracion_minutos,
        precio: Number(pkg.precio),
      });
    }

    setIsSubmitting(true);
    try {
      const order = await createInternalPresale({
        cliente_id: isNewClient ? null : selectedTutor?.id || null,
        tutor_nombre: tutorNombre,
        tutor_telefono: isNewClient ? `+52${tutorTelefono}` : tutorTelefono,
        tutor_email: isNewClient ? undefined : selectedTutor?.email,
        ninos: ninosPayload,
        total_estimado: totalEstimado,
        notas: `presale | Levantada por ${user.nombre_completo || user.email}`,
      });
      setCreatedOrder(order);
      showToast('Orden enviada a la cola de caja', 'success');
      loadQueue();
    } catch (err: any) {
      console.error('Error al crear orden interna:', err);
      showToast(err?.message || 'Error al enviar la orden a caja', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div style={{ padding: '1.25rem', maxWidth: '1200px', margin: '0 auto', display: 'grid', gap: '1.25rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <FontAwesomeIcon icon={faClipboardList} style={{ color: '#2563eb' }} /> Órdenes de Venta / Preventa
          </h1>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.9rem', color: '#64748b' }}>
            Levanta la orden desde fila para que caja solo ejecute el cobro.
          </p>
        </div>
        <button className="btn btn-ghost" onClick={onCancel}>
          <FontAwesomeIcon icon={faArrowLeft} style={{ marginRight: '6px' }} /> Volver
        </button>
      </div>

      {/* Confirmación de orden enviada */}
      {createdOrder ? (
        <div style={{ background: '#fff', border: '2px solid #22c55e', borderRadius: '14px', padding: '2rem', textAlign: 'center', maxWidth: '520px', margin: '0.5rem auto', boxShadow: '0 10px 25px rgba(0,0,0,0.06)' }}>
          <div style={{ width: '58px', height: '58px', borderRadius: '50%', background: '#dcfce7', color: '#16a34a', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.6rem', marginBottom: '0.75rem' }}>
            <FontAwesomeIcon icon={faCheck} />
          </div>
          <h2 style={{ margin: 0, color: '#166534', fontWeight: 800 }}>¡Orden Enviada a Caja!</h2>
          <p style={{ color: '#475569', fontSize: '0.92rem', margin: '0.5rem 0 1rem' }}>
            Folio: <strong>#{createdOrder.id.substring(0, 8).toUpperCase()}</strong> · Tutor: <strong>{createdOrder.tutor_nombre}</strong>
          </p>
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.9rem', textAlign: 'left', marginBottom: '1.25rem', display: 'grid', gap: '0.4rem', fontSize: '0.88rem' }}>
            {(createdOrder.ninos || []).map((n, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{n.nombre} — {n.paquete_nombre}</span>
                <strong>${Number(n.precio).toFixed(2)}</strong>
              </div>
            ))}
            <div style={{ borderTop: '1px solid #e2e8f0', marginTop: '0.4rem', paddingTop: '0.45rem', display: 'flex', justifyContent: 'space-between', fontSize: '1.05rem' }}>
              <strong>Total Estimado</strong>
              <strong style={{ color: '#15803d' }}>${Number(createdOrder.total_estimado).toFixed(2)}</strong>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              onClick={handleResetOrder}
              style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: '8px', padding: '0.75rem 1.4rem', fontWeight: 700, cursor: 'pointer' }}
            >
              <FontAwesomeIcon icon={faPlus} style={{ marginRight: '6px' }} /> Levantar otra orden
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.7fr) minmax(260px, 1fr)', gap: '1.25rem', alignItems: 'start' }}>
          {/* Panel principal */}
          <div style={{ background: '#fff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '1.25rem', display: 'grid', gap: '1.25rem' }}>
            {!selectedTutor && !isNewClient ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <strong style={{ color: '#0f172a', fontSize: '1rem' }}>1. Busca al tutor registrado</strong>
                  <button
                    type="button"
                    onClick={handleStartNewClient}
                    style={{ background: '#10b981', color: '#fff', border: 'none', borderRadius: '8px', padding: '0.5rem 0.9rem', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <FontAwesomeIcon icon={faUserPlus} /> Cliente nuevo
                  </button>
                </div>

                <div style={{ position: 'relative' }}>
                  <FontAwesomeIcon icon={faSearch} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Buscar por nombre o teléfono..."
                    autoFocus
                    style={{ width: '100%', padding: '0.8rem 0.9rem 0.8rem 2.4rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.95rem' }}
                  />
                </div>

                {isSearching && (
                  <div style={{ textAlign: 'center', color: '#64748b', fontSize: '0.88rem', padding: '0.5rem' }}>
                    <FontAwesomeIcon icon={faSpinner} spin /> Buscando...
                  </div>
                )}

                {!isSearching && searchResults.length > 0 && (
                  <div style={{ display: 'grid', gap: '0.5rem', maxHeight: '360px', overflowY: 'auto' }}>
                    {searchResults.map((tutor) => (
                      <button
                        key={tutor.id}
                        type="button"
                        onClick={() => handleSelectTutor(tutor)}
                        style={{
                          textAlign: 'left',
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          borderRadius: '10px',
                          padding: '0.8rem 1rem',
                          cursor: 'pointer',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '0.75rem',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.95rem' }}>{tutor.nombre}</div>
                          <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '2px' }}>
                            <FontAwesomeIcon icon={faPhone} style={{ marginRight: '4px' }} />
                            {formatDisplayPhone(tutor.telefono)} · {tutor.visitas_acumuladas || 0} visitas
                          </div>
                        </div>
                        <span style={{ background: '#dbeafe', color: '#1e40af', fontSize: '0.75rem', fontWeight: 700, padding: '4px 9px', borderRadius: '999px', whiteSpace: 'nowrap' }}>
                          {tutor.ninos?.length || 0} {tutor.ninos?.length === 1 ? 'niño' : 'niños'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {!isSearching && searchTerm.trim() && searchResults.length === 0 && (
                  <div style={{ textAlign: 'center', color: '#64748b', fontSize: '0.88rem', padding: '1rem', background: '#f8fafc', borderRadius: '10px' }}>
                    No se encontraron tutores registrados con "{searchTerm}". Puedes dar clic en <strong>Cliente nuevo</strong>.
                  </div>
                )}
              </>
            ) : (
              <>
                {/* Tutor seleccionado / nuevo */}
                <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '0.9rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#1d4ed8', textTransform: 'uppercase' }}>
                      {isNewClient ? 'Cliente nuevo' : 'Tutor seleccionado'}
                    </div>
                    {!isNewClient && selectedTutor && (
                      <>
                        <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '1.05rem' }}>{selectedTutor.nombre}</div>
                        <div style={{ fontSize: '0.82rem', color: '#475569' }}>{formatDisplayPhone(selectedTutor.telefono)}</div>
                      </>
                    )}
                  </div>
                  <button type="button" className="btn btn-ghost" onClick={handleResetOrder} style={{ fontSize: '0.82rem' }}>
                    Cambiar tutor
                  </button>
                </div>

                {isNewClient && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>Nombre del Tutor</label>
                      <input
                        type="text"
                        value={newTutorName}
                        onChange={(e) => setNewTutorName(e.target.value)}
                        placeholder="Nombre completo"
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>Teléfono (10 dígitos)</label>
                      <input
                        type="tel"
                        value={newTutorPhone}
                        onChange={(e) => setNewTutorPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        placeholder="3521234567"
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                      />
                    </div>
                  </div>
                )}

                {/* Niños registrados del tutor */}
                {!isNewClient && selectedTutor && selectedTutor.ninos && selectedTutor.ninos.length > 0 && (
                  <div style={{ display: 'grid', gap: '0.5rem' }}>
                    <strong style={{ fontSize: '0.9rem', color: '#0f172a' }}>
                      <FontAwesomeIcon icon={faChild} style={{ marginRight: '6px', color: '#f97316' }} />
                      2. Selecciona los niños que ingresarán
                    </strong>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      {selectedTutor.ninos.map((kid) => {
                        const isChecked = selectedChildren.some((c) => c.key === kid.id);
                        return (
                          <button
                            key={kid.id}
                            type="button"
                            onClick={() => toggleRegisteredChild(kid)}
                            style={{
                              padding: '0.55rem 0.9rem',
                              borderRadius: '8px',
                              border: `1.5px solid ${kid.en_lista_negra ? '#ef4444' : isChecked ? '#2563eb' : '#cbd5e1'}`,
                              background: kid.en_lista_negra ? '#fef2f2' : isChecked ? '#dbeafe' : '#fff',
                              color: kid.en_lista_negra ? '#b91c1c' : isChecked ? '#1e40af' : '#334155',
                              fontWeight: 700,
                              fontSize: '0.85rem',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                            }}
                          >
                            {isChecked && <FontAwesomeIcon icon={faCheck} />}
                            {kid.nombre} ({kid.edad || 0} años)
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Agregar niño extra / nuevo */}
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.85rem', display: 'grid', gap: '0.5rem' }}>
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#475569' }}>
                    {isNewClient ? 'Agregar niño(a)' : 'Agregar niño adicional / invitado'}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px auto', gap: '0.5rem', alignItems: 'center' }}>
                    <input
                      type="text"
                      value={newChildName}
                      onChange={(e) => setNewChildName(e.target.value)}
                      placeholder="Nombre del niño(a)"
                      style={{ padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                    />
                    <input
                      type="number"
                      min={0}
                      max={17}
                      value={newChildAge}
                      onChange={(e) => setNewChildAge(e.target.value)}
                      placeholder="Edad"
                      style={{ padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                    />
                    <button
                      type="button"
                      onClick={handleAddExtraChild}
                      style={{ background: '#0f172a', color: '#fff', border: 'none', borderRadius: '8px', padding: '0.6rem 0.9rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      <FontAwesomeIcon icon={faPlus} />
                    </button>
                  </div>
                </div>

                {/* Paquetes por niño seleccionado */}
                {selectedChildren.length > 0 && (
                  <div style={{ display: 'grid', gap: '0.6rem' }}>
                    <strong style={{ fontSize: '0.9rem', color: '#0f172a' }}>3. Asigna paquete a cada niño</strong>
                    {selectedChildren.map((child) => {
                      const pkg = getPackageById(child.paquete_id);
                      return (
                        <div key={child.key} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.75rem', display: 'grid', gridTemplateColumns: '1fr minmax(180px, 1.2fr) auto auto', gap: '0.65rem', alignItems: 'center' }}>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0f172a' }}>{child.nombre}</div>
                            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{child.edad} años{child.isNew ? ' · Nuevo' : ''}</div>
                          </div>
                          <select
                            value={child.paquete_id}
                            onChange={(e) => updateChildPackage(child.key, e.target.value)}
                            style={{ padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '0.85rem' }}
                          >
                            {packages.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.nombre} (${p.precio})
                              </option>
                            ))}
                          </select>
                          <strong style={{ color: '#15803d', fontSize: '0.92rem', minWidth: '64px', textAlign: 'right' }}>
                            ${pkg ? Number(pkg.precio).toFixed(2) : '0.00'}
                          </strong>
                          <button
                            type="button"
                            onClick={() => removeSelectedChild(child.key)}
                            style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', padding: '4px' }}
                            title="Quitar"
                          >
                            <FontAwesomeIcon icon={faTrash} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Resumen y botón enviar */}
                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 700 }}>TOTAL ESTIMADO EN CAJA</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0f172a' }}>${totalEstimado.toFixed(2)}</div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSubmitOrder}
                    disabled={isSubmitting || selectedChildren.length === 0}
                    style={{
                      background: isSubmitting || selectedChildren.length === 0 ? '#93c5fd' : '#2563eb',
                      color: '#fff',
                      border: 'none',
                      borderRadius: '10px',
                      padding: '0.85rem 1.5rem',
                      fontWeight: 800,
                      fontSize: '0.95rem',
                      cursor: isSubmitting || selectedChildren.length === 0 ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <FontAwesomeIcon icon={isSubmitting ? faSpinner : faPaperPlane} spin={isSubmitting} />
                    {isSubmitting ? 'Enviando...' : 'Enviar Orden a Caja'}
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Cola activa en caja */}
          <div style={{ background: '#fff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '1.1rem', display: 'grid', gap: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ color: '#0f172a', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <FontAwesomeIcon icon={faClock} style={{ color: '#f59e0b' }} /> Cola en Caja ({pendingQueue.length})
              </strong>
              {loadingQueue && <FontAwesomeIcon icon={faSpinner} spin style={{ color: '#94a3b8', fontSize: '0.85rem' }} />}
            </div>

            {pendingQueue.length === 0 ? (
              <div style={{ fontSize: '0.83rem', color: '#94a3b8', fontStyle: 'italic', padding: '0.75rem 0' }}>
                No hay órdenes pendientes en caja.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: '0.5rem', maxHeight: '420px', overflowY: 'auto' }}>
                {pendingQueue.map((p) => (
                  <div key={p.id} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderLeft: '3px solid #2563eb', borderRadius: '8px', padding: '0.65rem 0.75rem', fontSize: '0.82rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                      <strong style={{ color: '#0f172a' }}>{p.tutor_nombre}</strong>
                      <strong style={{ color: '#15803d' }}>${Number(p.total_estimado || 0).toFixed(2)}</strong>
                    </div>
                    <div style={{ color: '#64748b', fontSize: '0.76rem', marginTop: '2px' }}>
                      #{p.id.substring(0, 8).toUpperCase()} · {p.ninos?.length || 0} {p.ninos?.length === 1 ? 'niño' : 'niños'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
