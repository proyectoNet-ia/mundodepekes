import React, { useState } from 'react';
import styles from './Navigation.module.css';
import { authService, type UserRole, type UserProfile } from '../lib/authService';
import { ConfirmDialog } from './ConfirmDialog';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { 
  faArrowRightFromBracket, 
  faChartLine, 
  faTicketAlt, 
  faStore, 
  faAddressBook, 
  faChartPie, 
  faBoxes, 
  faCogs, 
  faGamepad,
  faMoneyBillWave,
  faShieldAlt,
  faUserCircle,
  faBars,
  faTimes,
  faCloudUploadAlt,
  faKey,
  faTrashAlt,
  faClipboardList
} from '@fortawesome/free-solid-svg-icons';
import { syncService } from '../lib/syncService';
import { OfflineDB } from '../lib/offlineDb';
import { useEffect } from 'react';
import { getSystemSettings } from '../lib/settingsService';
import { DynamicPinGeneratorModal } from './DynamicPinGeneratorModal';

interface NavigationProps {
  activeTab: 'ingresos' | 'quick_presale' | 'dashboard' | 'treasury' | 'analytics' | 'audit' | 'config' | 'records' | 'stock' | 'pos' | 'birthdays';
  setActiveTab: (tab: 'ingresos' | 'quick_presale' | 'dashboard' | 'treasury' | 'analytics' | 'audit' | 'config' | 'records' | 'stock' | 'pos' | 'birthdays') => void;
  userRole?: UserRole;
  user?: UserProfile;
}

const TAB_LABELS: Record<string, string> = {
  dashboard: 'Monitoreo',
  ingresos: 'Ingresos',
  quick_presale: 'Preventa',
  pos: 'Tienda / POS',
  records: 'Registros',
  treasury: 'Caja / Ventas',
  analytics: 'Analíticas',
  audit: 'Auditoría',
  stock: 'Inventarios',
  birthdays: 'Cumpleaños',
  config: 'Ajustes',
};

export const Navigation: React.FC<NavigationProps> = ({ activeTab, setActiveTab, userRole, user }) => {
    const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
    const [showPurgeConfirm, setShowPurgeConfirm] = useState(false);
    const [showPinModal, setShowPinModal] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [pendingSync, setPendingSync] = useState(0);
    const [systemLogo, setSystemLogo] = useState<string | null>(null);

    useEffect(() => {
      getSystemSettings().then(settings => {
          if (settings.logo_url) setSystemLogo(settings.logo_url);
      });
      return syncService.onChange(setPendingSync);
    }, []);

    const handleLogout = async () => {
        await authService.signOut();
        setShowLogoutConfirm(false);
    };

    const handlePurgeOffline = async () => {
        try {
            await OfflineDB.hardReset();
        } catch (e) {
            console.error('Error al purgar IndexedDB:', e);
        }
        setShowPurgeConfirm(false);
        window.location.reload();
    };

    const canSee = (tab: string) => {
        if (tab === 'birthdays') return true;
        if (tab === 'quick_presale') return userRole === 'admin' || userRole === 'gerente';
        if (userRole === 'admin') return true;
        switch (userRole) {
            case 'gerente':
                return ['dashboard', 'ingresos', 'pos', 'records', 'treasury', 'stock', 'birthdays'].includes(tab);
            case 'cajero':
                return ['dashboard', 'ingresos', 'pos', 'treasury', 'records'].includes(tab);
            case 'supervisor':
                return ['dashboard', 'ingresos', 'records', 'treasury', 'stock', 'pos', 'birthdays'].includes(tab);
            case 'analista':
                return ['analytics', 'audit'].includes(tab);
            default:
                return ['dashboard'].includes(tab);
        }
    };

    const handleTabSelect = (tab: Parameters<typeof setActiveTab>[0]) => {
        setActiveTab(tab);
        setDrawerOpen(false);
    };

    const navItems = (
        <>
          {canSee('dashboard') && (
            <button className={`${styles.tab} ${activeTab === 'dashboard' ? styles.active : ''}`} onClick={() => handleTabSelect('dashboard')}>
              <div className={styles.tabIcon}><FontAwesomeIcon icon={faChartLine} /></div>
              <div className={styles.tabTextGroup}>
                <span className={styles.tabTitle}>Monitoreo</span>
                <span className={styles.tabSubtitle}>Niños y Ocupación Total</span>
              </div>
            </button>
          )}
          {canSee('ingresos') && (
            <button className={`${styles.tab} ${activeTab === 'ingresos' ? styles.active : ''}`} onClick={() => handleTabSelect('ingresos')}>
              <div className={styles.tabIcon}><FontAwesomeIcon icon={faTicketAlt} /></div>
              <div className={styles.tabTextGroup}>
                <span className={styles.tabTitle}>Ingresos</span>
                <span className={styles.tabSubtitle}>Nueva Venta y Tickets</span>
              </div>
            </button>
          )}
          {canSee('pos') && (
            <button className={`${styles.tab} ${activeTab === 'pos' ? styles.active : ''}`} onClick={() => handleTabSelect('pos')}>
              <div className={styles.tabIcon}><FontAwesomeIcon icon={faStore} /></div>
              <div className={styles.tabTextGroup}>
                <span className={styles.tabTitle}>Tienda / POS</span>
                <span className={styles.tabSubtitle}>Venta de Productos</span>
              </div>
            </button>
          )}
          {canSee('records') && (
            <button className={`${styles.tab} ${activeTab === 'records' ? styles.active : ''}`} onClick={() => handleTabSelect('records')}>
              <div className={styles.tabIcon}><FontAwesomeIcon icon={faAddressBook} /></div>
              <div className={styles.tabTextGroup}>
                <span className={styles.tabTitle}>Registros</span>
                <span className={styles.tabSubtitle}>Historial de Clientes</span>
              </div>
            </button>
          )}
          {canSee('treasury') && (
            <button className={`${styles.tab} ${activeTab === 'treasury' ? styles.active : ''}`} onClick={() => handleTabSelect('treasury')}>
              <div className={styles.tabIcon}><FontAwesomeIcon icon={faMoneyBillWave} /></div>
              <div className={styles.tabTextGroup}>
                <span className={styles.tabTitle}>Caja / Ventas</span>
                <span className={styles.tabSubtitle}>Cortes y Gastos Diarios</span>
              </div>
            </button>
          )}
          {canSee('analytics') && (
            <button className={`${styles.tab} ${activeTab === 'analytics' ? styles.active : ''}`} onClick={() => handleTabSelect('analytics')}>
              <div className={styles.tabIcon}><FontAwesomeIcon icon={faChartPie} /></div>
              <div className={styles.tabTextGroup}>
                <span className={styles.tabTitle}>Analíticas</span>
                <span className={styles.tabSubtitle}>Reportes y Proyecciones</span>
              </div>
            </button>
          )}
          {canSee('audit') && (
            <button className={`${styles.tab} ${activeTab === 'audit' ? styles.active : ''}`} onClick={() => handleTabSelect('audit')}>
              <div className={styles.tabIcon}><FontAwesomeIcon icon={faShieldAlt} /></div>
              <div className={styles.tabTextGroup}>
                <span className={styles.tabTitle}>Auditoría</span>
                <span className={styles.tabSubtitle}>Radar de Rendimiento</span>
              </div>
            </button>
          )}
          {canSee('stock') && (
            <button className={`${styles.tab} ${activeTab === 'stock' ? styles.active : ''}`} onClick={() => handleTabSelect('stock')}>
              <div className={styles.tabIcon}><FontAwesomeIcon icon={faBoxes} /></div>
              <div className={styles.tabTextGroup}>
                <span className={styles.tabTitle}>Inventarios</span>
                <span className={styles.tabSubtitle}>Gestión de Artículos</span>
              </div>
            </button>
          )}
          {canSee('birthdays') && (
            <button className={`${styles.tab} ${activeTab === 'birthdays' ? styles.active : ''}`} onClick={() => handleTabSelect('birthdays')}>
              <div className={styles.tabIcon}><FontAwesomeIcon icon={faGamepad} /></div>
              <div className={styles.tabTextGroup}>
                <span className={styles.tabTitle}>Cumpleaños</span>
                <span className={styles.tabSubtitle}>Eventos y Festejos</span>
              </div>
            </button>
          )}
          {['admin', 'gerente', 'cajero', 'supervisor'].includes(userRole || '') && (
            <button className={`${styles.tab} ${activeTab === 'config' ? styles.active : ''}`} onClick={() => handleTabSelect('config')}>
              <div className={styles.tabIcon}><FontAwesomeIcon icon={faCogs} /></div>
              <div className={styles.tabTextGroup}>
                <span className={styles.tabTitle}>Ajustes</span>
                <span className={styles.tabSubtitle}>{userRole === 'admin' ? 'Configurar el Parque' : 'Impresoras'}</span>
              </div>
            </button>
          )}
        </>
    );

    return (
      <>
        {/* ── DESKTOP SIDEBAR ── */}
        <nav className={styles.navContainer}>
            <div className={styles.logo}>
              {systemLogo ? (
                <img src={systemLogo} alt="Logo" style={{ maxWidth: '80%', maxHeight: '45px', objectFit: 'contain' }} />
              ) : (
                <>
                  <span className={styles.logoIcon}><FontAwesomeIcon icon={faGamepad} /></span>
                  <span className={styles.logoText}>PekePark <span className={styles.adminText}>Admin</span></span>
                </>
              )}
            </div>
            <div className={styles.tabs}>{navItems}</div>
            
            {pendingSync > 0 && (
                <div className={styles.syncStatusCard} onClick={() => syncService.syncNow()}>
                    <div className={styles.syncIcon}><FontAwesomeIcon icon={faCloudUploadAlt} spin /></div>
                    <div className={styles.syncInfo}>
                        <strong>Modo Offline</strong>
                        <span>{pendingSync} pendientes</span>
                    </div>
                </div>
            )}

            {canSee('quick_presale') && (
                <button
                    type="button"
                    onClick={() => handleTabSelect('quick_presale')}
                    style={{
                        margin: '0.4rem 1rem',
                        padding: '0.65rem 0.85rem',
                        background: activeTab === 'quick_presale'
                            ? 'linear-gradient(135deg, #c2410c 0%, #7c2d12 100%)'
                            : 'linear-gradient(135deg, #ea580c 0%, #9a3412 100%)',
                        border: activeTab === 'quick_presale' ? '1.5px solid #fdba74' : '1px solid #fb923c',
                        borderRadius: '10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-start',
                        gap: '0.65rem',
                        cursor: 'pointer',
                        color: '#ffffff',
                        boxShadow: activeTab === 'quick_presale'
                            ? '0 0 0 2px rgba(251, 146, 60, 0.35), 0 4px 12px rgba(234, 88, 12, 0.35)'
                            : '0 2px 6px rgba(154, 52, 18, 0.25)',
                        transition: 'all 0.2s ease'
                    }}
                >
                    <div style={{
                        width: '30px',
                        height: '30px',
                        flexShrink: 0,
                        borderRadius: '8px',
                        background: 'rgba(255, 255, 255, 0.16)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#fed7aa'
                    }}>
                        <FontAwesomeIcon icon={faClipboardList} />
                    </div>
                    <div style={{ textAlign: 'left', display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, lineHeight: 1.1 }}>Preventa</span>
                        <span style={{ fontSize: '0.68rem', color: '#ffedd5' }}>Fila rápida para caja</span>
                    </div>
                </button>
            )}

            {userRole === 'admin' && (
                <button 
                    type="button"
                    onClick={() => setShowPinModal(true)}
                    style={{
                        margin: '0.4rem 1rem',
                        padding: '0.65rem 0.85rem',
                        background: 'linear-gradient(135deg, #02457a 0%, #001b48 100%)',
                        border: '1px solid #0284c7',
                        borderRadius: '10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-start',
                        gap: '0.6rem',
                        color: '#ffffff',
                        cursor: 'pointer',
                        boxShadow: '0 2px 6px rgba(2, 69, 122, 0.25)',
                        transition: 'all 0.2s ease'
                    }}
                >
                    <div style={{
                        width: '28px',
                        height: '28px',
                        flexShrink: 0,
                        borderRadius: '6px',
                        background: 'rgba(255, 255, 255, 0.15)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#38bdf8'
                    }}>
                        <FontAwesomeIcon icon={faKey} />
                    </div>
                    <div style={{ textAlign: 'left', display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, lineHeight: 1.1 }}>PIN Dinámico</span>
                        <span style={{ fontSize: '0.68rem', color: '#93c5fd' }}>Autorización 1 uso (OTP)</span>
                    </div>
                </button>
            )}

            {userRole === 'admin' && (
                <div style={{ 
                    padding: '0.75rem 1rem', 
                    margin: '0.5rem 1rem',
                    background: localStorage.getItem('modo_entrenamiento') === 'true' ? '#fef2f2' : '#f8fafc',
                    border: localStorage.getItem('modo_entrenamiento') === 'true' ? '1px solid #fca5a5' : '1px solid #e2e8f0',
                    borderRadius: '8px', 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'space-between', 
                    fontSize: '0.85rem', 
                    color: localStorage.getItem('modo_entrenamiento') === 'true' ? '#991b1b' : '#334155' 
                }}>
                    <span style={{ fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>🔧</span> Modo Pruebas
                    </span>
                    <label style={{ position: 'relative', display: 'inline-block', width: '36px', height: '20px' }}>
                        <input 
                            type="checkbox" 
                            checked={localStorage.getItem('modo_entrenamiento') === 'true'} 
                            onChange={(e) => {
                                localStorage.setItem('modo_entrenamiento', e.target.checked ? 'true' : 'false');
                                window.location.reload();
                            }}
                            style={{ opacity: 0, width: 0, height: 0 }}
                        />
                        <span style={{
                            position: 'absolute',
                            cursor: 'pointer',
                            top: 0, left: 0, right: 0, bottom: 0,
                            backgroundColor: localStorage.getItem('modo_entrenamiento') === 'true' ? '#ef4444' : '#ccc',
                            transition: '.4s',
                            borderRadius: '20px'
                        }}>
                            <span style={{
                                position: 'absolute',
                                content: '""',
                                height: '14px', width: '14px',
                                left: localStorage.getItem('modo_entrenamiento') === 'true' ? '18px' : '3px',
                                bottom: '3px',
                                backgroundColor: 'white',
                                transition: '.4s',
                                borderRadius: '50%'
                            }}></span>
                        </span>
                    </label>
                </div>
            )}

            {/* Botón de Emergencia para Purgar Cola Offline (Solo Admin) */}
            {userRole === 'admin' && (
                <button 
                    type="button"
                    onClick={() => setShowPurgeConfirm(true)}
                    style={{
                        margin: '0.4rem 1rem',
                        padding: '0.65rem 0.85rem',
                        background: 'linear-gradient(135deg, #7f1d1d 0%, #450a0a 100%)',
                        border: '1px solid #ef4444',
                        borderRadius: '10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-start',
                        gap: '0.6rem',
                        color: '#ffffff',
                        cursor: 'pointer',
                        boxShadow: '0 2px 6px rgba(185, 28, 28, 0.25)',
                        transition: 'all 0.2s ease'
                    }}
                    title="Vaciar cola de ventas offline y reiniciar base local"
                >
                    <div style={{
                        width: '28px',
                        height: '28px',
                        flexShrink: 0,
                        borderRadius: '6px',
                        background: 'rgba(255, 255, 255, 0.15)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#fca5a5'
                    }}>
                        <FontAwesomeIcon icon={faTrashAlt} />
                    </div>
                    <div style={{ textAlign: 'left', display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, lineHeight: 1.1 }}>Resetear Offline</span>
                        <span style={{ fontSize: '0.68rem', color: '#fca5a5' }}>Vaciar cola de caja</span>
                    </div>
                </button>
            )}

            <div className={styles.premiumCardWrapper}>
              {user && (
                <div className={styles.userPremiumCard}>
                  <div className={styles.userAvatar}><FontAwesomeIcon icon={faUserCircle} /></div>
                  <div className={styles.userInfo}>
                    <span className={styles.userEmail}>{(user.nombre_completo || 'USUARIO').toUpperCase()}</span>
                    <span className={styles.userRoleBadge}>{userRole?.toUpperCase()}</span>
                  </div>
                </div>
              )}
            </div>
            <button className={styles.logoutBtn} onClick={() => setShowLogoutConfirm(true)}>
              <FontAwesomeIcon icon={faArrowRightFromBracket} />
              <span>Cerrar Sesión</span>
            </button>
        </nav>

        {/* ── MOBILE TOP BAR ── */}
        <div className={styles.mobileTopBar}>
          <button className={styles.hamburgerBtn} onClick={() => setDrawerOpen(true)} aria-label="Menú">
            <FontAwesomeIcon icon={faBars} />
          </button>
          <span className={styles.mobileActiveLabel}>{TAB_LABELS[activeTab] || 'PekePark'}</span>
          
          {userRole === 'admin' ? (
            <button 
              onClick={() => setShowPinModal(true)}
              style={{
                background: 'linear-gradient(135deg, #02457a 0%, #001b48 100%)',
                color: '#ffffff',
                border: '1px solid #38bdf8',
                borderRadius: '8px',
                padding: '0.35rem 0.6rem',
                fontSize: '0.75rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '0.3rem',
                cursor: 'pointer'
              }}
              title="Generar PIN Dinámico OTP"
            >
              <FontAwesomeIcon icon={faKey} style={{ color: '#38bdf8' }} />
              <span>PIN</span>
            </button>
          ) : (
            <div style={{ width: 40 }} />
          )}
        </div>

        {/* ── DRAWER OVERLAY ── */}
        <div className={`${styles.drawerOverlay} ${drawerOpen ? styles.open : ''}`} onClick={() => setDrawerOpen(false)} />

        {/* ── MOBILE DRAWER ── */}
        <nav className={`${styles.drawer} ${drawerOpen ? styles.open : ''}`}>
          <div className={styles.drawerHeader}>
            <div className={styles.logo}>
              {systemLogo ? (
                <img src={systemLogo} alt="Logo" style={{ maxWidth: '180px', maxHeight: '40px', objectFit: 'contain' }} />
              ) : (
                <>
                  <span className={styles.logoIcon}><FontAwesomeIcon icon={faGamepad} /></span>
                  <span className={styles.logoText}>PekePark <span className={styles.adminText}>Admin</span></span>
                </>
              )}
            </div>
            <button className={styles.drawerCloseBtn} onClick={() => setDrawerOpen(false)} aria-label="Cerrar menú">
              <FontAwesomeIcon icon={faTimes} />
            </button>
          </div>
          <div className={styles.tabs}>{navItems}</div>
          
          {canSee('quick_presale') && (
              <button
                  type="button"
                  onClick={() => handleTabSelect('quick_presale')}
                  style={{
                      margin: '0.4rem 1rem',
                      padding: '0.65rem 0.85rem',
                      background: activeTab === 'quick_presale'
                          ? 'linear-gradient(135deg, #c2410c 0%, #7c2d12 100%)'
                          : 'linear-gradient(135deg, #ea580c 0%, #9a3412 100%)',
                      border: activeTab === 'quick_presale' ? '1.5px solid #fdba74' : '1px solid #fb923c',
                      borderRadius: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '0.65rem',
                      cursor: 'pointer',
                      color: '#ffffff',
                      boxShadow: activeTab === 'quick_presale'
                          ? '0 0 0 2px rgba(251, 146, 60, 0.35), 0 4px 12px rgba(234, 88, 12, 0.35)'
                          : '0 2px 6px rgba(154, 52, 18, 0.25)',
                      transition: 'all 0.2s ease'
                  }}
              >
                  <div style={{
                      width: '30px',
                      height: '30px',
                      flexShrink: 0,
                      borderRadius: '8px',
                      background: 'rgba(255, 255, 255, 0.16)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#fed7aa'
                  }}>
                      <FontAwesomeIcon icon={faClipboardList} />
                  </div>
                  <div style={{ textAlign: 'left', display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 700, lineHeight: 1.1 }}>Preventa</span>
                      <span style={{ fontSize: '0.68rem', color: '#ffedd5' }}>Fila rápida para caja</span>
                  </div>
              </button>
          )}

          {userRole === 'admin' && (
              <button 
                  type="button"
                  onClick={() => { setShowPinModal(true); setDrawerOpen(false); }}
                  style={{
                      margin: '0.4rem 1rem',
                      padding: '0.65rem 0.85rem',
                      background: 'linear-gradient(135deg, #02457a 0%, #001b48 100%)',
                      border: '1px solid #0284c7',
                      borderRadius: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '0.6rem',
                      color: '#ffffff',
                      cursor: 'pointer',
                      boxShadow: '0 2px 6px rgba(2, 69, 122, 0.25)'
                  }}
              >
                  <div style={{
                      width: '28px',
                      height: '28px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      background: 'rgba(255, 255, 255, 0.15)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#38bdf8'
                  }}>
                      <FontAwesomeIcon icon={faKey} />
                  </div>
                  <div style={{ textAlign: 'left', display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 700, lineHeight: 1.1 }}>PIN Dinámico</span>
                      <span style={{ fontSize: '0.68rem', color: '#93c5fd' }}>Autorización 1 uso (OTP)</span>
                  </div>
              </button>
          )}

          {userRole === 'admin' && (
              <div style={{ 
                  padding: '0.75rem 1rem', 
                  margin: '0.5rem 1rem',
                  background: localStorage.getItem('modo_entrenamiento') === 'true' ? '#fef2f2' : '#f8fafc',
                  border: localStorage.getItem('modo_entrenamiento') === 'true' ? '1px solid #fca5a5' : '1px solid #e2e8f0',
                  borderRadius: '8px', 
                  display: 'flex', 
                  alignItems: 'center', 
                  justifyContent: 'space-between', 
                  fontSize: '0.85rem', 
                  color: localStorage.getItem('modo_entrenamiento') === 'true' ? '#991b1b' : '#334155' 
              }}>
                  <span style={{ fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span>🔧</span> Modo Pruebas
                  </span>
                  <label style={{ position: 'relative', display: 'inline-block', width: '36px', height: '20px' }}>
                      <input 
                          type="checkbox" 
                          checked={localStorage.getItem('modo_entrenamiento') === 'true'} 
                          onChange={(e) => {
                              localStorage.setItem('modo_entrenamiento', e.target.checked ? 'true' : 'false');
                              window.location.reload();
                          }}
                          style={{ opacity: 0, width: 0, height: 0 }}
                      />
                      <span style={{
                          position: 'absolute',
                          cursor: 'pointer',
                          top: 0, left: 0, right: 0, bottom: 0,
                          backgroundColor: localStorage.getItem('modo_entrenamiento') === 'true' ? '#ef4444' : '#ccc',
                          transition: '.4s',
                          borderRadius: '20px'
                      }}>
                          <span style={{
                              position: 'absolute',
                              content: '""',
                              height: '14px', width: '14px',
                              left: localStorage.getItem('modo_entrenamiento') === 'true' ? '18px' : '3px',
                              bottom: '3px',
                              backgroundColor: 'white',
                              transition: '.4s',
                              borderRadius: '50%'
                          }}></span>
                      </span>
                  </label>
              </div>
          )}

          {/* Botón de Emergencia para Purgar Cola Offline (Solo Admin) */}
          {userRole === 'admin' && (
              <button 
                  type="button"
                  onClick={() => { setShowPurgeConfirm(true); setDrawerOpen(false); }}
                  style={{
                      margin: '0.4rem 1rem',
                      padding: '0.65rem 0.85rem',
                      background: 'linear-gradient(135deg, #7f1d1d 0%, #450a0a 100%)',
                      border: '1px solid #ef4444',
                      borderRadius: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-start',
                      gap: '0.6rem',
                      color: '#ffffff',
                      cursor: 'pointer',
                      boxShadow: '0 2px 6px rgba(185, 28, 28, 0.25)',
                      transition: 'all 0.2s ease'
                  }}
                  title="Vaciar cola de ventas offline y reiniciar base local"
              >
                  <div style={{
                      width: '28px',
                      height: '28px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      background: 'rgba(255, 255, 255, 0.15)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#fca5a5'
                  }}>
                      <FontAwesomeIcon icon={faTrashAlt} />
                  </div>
                  <div style={{ textAlign: 'left', display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 700, lineHeight: 1.1 }}>Resetear Offline</span>
                      <span style={{ fontSize: '0.68rem', color: '#fca5a5' }}>Vaciar cola de caja</span>
                  </div>
              </button>
          )}

          <div className={styles.premiumCardWrapper}>
            {user && (
              <div className={styles.userPremiumCard}>
                <div className={styles.userAvatar}><FontAwesomeIcon icon={faUserCircle} /></div>
                <div className={styles.userInfo}>
                  <span className={styles.userEmail}>{(user.nombre_completo || 'USUARIO').toUpperCase()}</span>
                  <span className={styles.userRoleBadge}>{userRole?.toUpperCase()}</span>
                </div>
              </div>
            )}
          </div>
          <button className={styles.logoutBtn} onClick={() => setShowLogoutConfirm(true)}>
            <FontAwesomeIcon icon={faArrowRightFromBracket} />
            <span>Cerrar Sesión</span>
          </button>
        </nav>

        <ConfirmDialog
            isOpen={showLogoutConfirm}
            title="Cerrar Sesión"
            message="¿Desea cerrar la sesión de PekePark Admin?"
            onCancel={() => setShowLogoutConfirm(false)}
            onConfirm={handleLogout}
        />

        <ConfirmDialog
            isOpen={showPurgeConfirm}
            title="Purgar Cola de Ventas Offline"
            message="¿Deseas vaciar la cola de ventas offline y reiniciar la memoria del navegador? Usa esta opción si la terminal presenta ventas atascadas o duplicados."
            confirmText="Sí, vaciar y reiniciar"
            cancelText="Cancelar"
            status="danger"
            onCancel={() => setShowPurgeConfirm(false)}
            onConfirm={handlePurgeOffline}
        />

        {/* Modal de Generación de PIN Dinámico OTP */}
        <DynamicPinGeneratorModal
            isOpen={showPinModal}
            onClose={() => setShowPinModal(false)}
        />
      </>
    );
};
