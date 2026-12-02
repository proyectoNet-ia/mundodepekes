import React, { useState, useEffect, useCallback, useMemo } from 'react';
import styles from './SystemLogs.module.css';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faStethoscope,
  faRotate,
  faCloudArrowUp,
  faDownload,
  faBug,
  faTrash,
  faEye,
  faTimes,
  faCopy,
  faCheck,
  faDesktop,
  faTriangleExclamation,
  faWifi,
  faDatabase,
  faPrint,
  faUserShield,
  faHardDrive,
  faMobileScreenButton,
} from '@fortawesome/free-solid-svg-icons';
import {
  systemLogService,
  type SystemLogEntry,
  type LogSeverity,
  type LogCategory,
} from '../../lib/systemLogService';
import { runSystemHealthCheck, type HealthReport, type HealthCheckItem } from '../../lib/healthCheckService';
import { useToast } from '../../components/Toast';
import { ConfirmDialog } from '../../components/ConfirmDialog';

const HEALTH_ICONS: Record<HealthCheckItem['key'], any> = {
  network: faWifi,
  supabase: faDatabase,
  session: faUserShield,
  offlineDb: faHardDrive,
  printer: faPrint,
  pwa: faMobileScreenButton,
};

export const SystemLogs: React.FC = () => {
  const { showToast } = useToast();
  const [deviceLabel, setDeviceLabel] = useState(() => systemLogService.getDeviceLabel());
  const [healthReport, setHealthReport] = useState<HealthReport | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);

  const [logs, setLogs] = useState<SystemLogEntry[]>([]);
  const [fromCloud, setFromCloud] = useState(true);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [pendingCount, setPendingCount] = useState(() => systemLogService.getPendingLogs().length);

  const [severityFilter, setSeverityFilter] = useState<LogSeverity | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<LogCategory | 'ALL'>('ALL');
  const [deviceFilter, setDeviceFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const [selectedLog, setSelectedLog] = useState<SystemLogEntry | null>(null);
  const [showPurgeConfirm, setShowPurgeConfirm] = useState(false);

  const deviceId = useMemo(() => systemLogService.getDeviceId(), []);

  const loadLogs = useCallback(async () => {
    setIsLoadingLogs(true);
    try {
      const res = await systemLogService.fetchLogs({
        severity: severityFilter,
        category: categoryFilter,
        deviceId: deviceFilter,
        search: searchTerm,
        limit: 50,
      });
      setLogs(res.logs);
      setFromCloud(res.fromCloud);
      setCloudError(res.error || null);
      setPendingCount(systemLogService.getPendingLogs().length);
    } finally {
      setIsLoadingLogs(false);
    }
  }, [severityFilter, categoryFilter, deviceFilter, searchTerm]);

  const executeHealthCheck = useCallback(
    async (saveSnapshot = false) => {
      setIsCheckingHealth(true);
      try {
        const report = await runSystemHealthCheck(saveSnapshot);
        setHealthReport(report);
        if (saveSnapshot) {
          showToast(`Chequeo guardado en bitácora (${report.overall})`, report.overall === 'FAIL' ? 'warning' : 'success');
          loadLogs();
        }
      } finally {
        setIsCheckingHealth(false);
      }
    },
    [loadLogs, showToast]
  );

  useEffect(() => {
    executeHealthCheck(false);
  }, [executeHealthCheck]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  // Suscripción en tiempo real para ver errores de la PC del negocio al instante
  useEffect(() => {
    const unsubRealtime = systemLogService.subscribeRealtime((newLog) => {
      setLogs((prev) => {
        if (prev.some((l) => l.id && l.id === newLog.id)) return prev;
        return [newLog, ...prev].slice(0, 50);
      });
    });

    const unsubLocal = systemLogService.onChange(() => {
      setPendingCount(systemLogService.getPendingLogs().length);
    });

    return () => {
      unsubRealtime();
      unsubLocal();
    };
  }, []);

  const uniqueDevices = useMemo(() => {
    const map = new Map<string, string>();
    map.set(deviceId, deviceLabel);
    logs.forEach((l) => {
      if (l.device_id) {
        map.set(l.device_id, l.device_label || l.device_id.slice(0, 8));
      }
    });
    return Array.from(map.entries());
  }, [logs, deviceId, deviceLabel]);

  const handleSaveDeviceLabel = () => {
    systemLogService.setDeviceLabel(deviceLabel);
    showToast(`Terminal identificada como "${deviceLabel.trim() || 'Terminal'}"`, 'success');
  };

  const handleFlushPending = async () => {
    const res = await systemLogService.flushPendingLogs();
    setPendingCount(res.remaining);
    if (res.sent > 0) {
      showToast(`${res.sent} log(s) locales subidos a Supabase`, 'success');
      loadLogs();
    } else if (res.remaining > 0) {
      showToast('No se pudieron subir los logs pendientes (revisa conexión o tabla SQL)', 'warning');
    } else {
      showToast('No hay logs locales pendientes', 'info');
    }
  };

  const handleTestLog = async () => {
    await systemLogService.log({
      severity: 'WARN',
      category: 'RUNTIME',
      module: 'SystemLogsTest',
      message: `Prueba diagnóstica generada desde ${deviceLabel}`,
      context: { testRun: true, timestamp: new Date().toISOString() },
      force: true,
    });
    showToast('Evento de prueba registrado en el log', 'info');
    loadLogs();
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      terminal: { deviceId, deviceLabel },
      healthReport,
      logs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pekes-diagnostico-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyLog = async (entry: SystemLogEntry) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(entry, null, 2));
      showToast('Detalle copiado al portapapeles', 'success');
    } catch {
      showToast('No se pudo copiar al portapapeles', 'warning');
    }
  };

  const handlePurgeOld = async () => {
    setShowPurgeConfirm(false);
    try {
      const deleted = await systemLogService.purgeOldLogs(7);
      showToast(`Se eliminaron ${deleted} registros antiguos (> 7 días)`, 'success');
      loadLogs();
    } catch (err: any) {
      showToast(`No se pudo limpiar: ${err?.message || 'Error'}`, 'error');
    }
  };

  return (
    <section className={styles.container}>
      <div className={styles.header}>
        <div className={styles.headerTitle}>
          <div className={styles.iconCircle}>
            <FontAwesomeIcon icon={faStethoscope} />
          </div>
          <div>
            <h3>Salud del Sistema y Bitácora de Errores</h3>
            <p>Monitoreo en tiempo real entre terminales (PC del negocio vs. desarrollo)</p>
          </div>
        </div>

        <div className={styles.deviceBox}>
          <FontAwesomeIcon icon={faDesktop} style={{ color: '#475569' }} />
          <input
            type="text"
            className={styles.deviceInput}
            value={deviceLabel}
            onChange={(e) => setDeviceLabel(e.target.value)}
            placeholder="Ej. Caja Principal"
            aria-label="Etiqueta de esta computadora"
          />
          <button type="button" className="btn btn-secondary" onClick={handleSaveDeviceLabel} style={{ padding: '0.4rem 0.7rem', fontSize: '0.8rem' }}>
            <FontAwesomeIcon icon={faCheck} /> Guardar PC
          </button>
          <span className={styles.deviceIdTag} title={deviceId}>
            ID: {deviceId.slice(0, 8)}
          </span>
        </div>
      </div>

      <div className={styles.actionsBar}>
        <button type="button" className="btn btn-primary" onClick={() => executeHealthCheck(false)} disabled={isCheckingHealth}>
          <FontAwesomeIcon icon={faRotate} spin={isCheckingHealth} /> {isCheckingHealth ? 'Analizando...' : 'Verificar Salud'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => executeHealthCheck(true)} disabled={isCheckingHealth}>
          <FontAwesomeIcon icon={faCloudArrowUp} /> Guardar Chequeo en Nube
        </button>
        {pendingCount > 0 && (
          <button type="button" className="btn btn-secondary" onClick={handleFlushPending}>
            <FontAwesomeIcon icon={faCloudArrowUp} /> Subir Logs Locales ({pendingCount})
          </button>
        )}
        <button type="button" className="btn btn-secondary" onClick={handleTestLog}>
          <FontAwesomeIcon icon={faBug} /> Registrar Prueba
        </button>
        <button type="button" className="btn btn-secondary" onClick={handleExportJson}>
          <FontAwesomeIcon icon={faDownload} /> Exportar JSON
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setShowPurgeConfirm(true)}
          style={{ marginLeft: 'auto', color: '#b91c1c' }}
        >
          <FontAwesomeIcon icon={faTrash} /> Limpiar &gt; 7 días
        </button>
      </div>

      {healthReport && (
        <div className={styles.healthGrid}>
          {healthReport.checks.map((item) => (
            <div key={item.key} className={styles.healthCard}>
              <div className={styles.healthCardTop}>
                <span className={styles.healthTitle}>
                  <FontAwesomeIcon icon={HEALTH_ICONS[item.key]} style={{ color: 'var(--brand-600)' }} />
                  {item.label}
                </span>
                <span className={`${styles.statusBadge} ${styles[`status${item.status}`]}`}>{item.status}</span>
              </div>
              <div className={styles.healthSummary}>{item.summary}</div>
            </div>
          ))}
        </div>
      )}

      {!fromCloud && (
        <div className={styles.noticeBanner}>
          <FontAwesomeIcon icon={faTriangleExclamation} />
          <span>
            Mostrando historial local de esta PC. Si aún no ejecutas la migración <code>20_create_system_logs.sql</code> en Supabase, ejecútala para centralizar los logs de todas las computadoras ({cloudError || 'tabla no disponible'}).
          </span>
        </div>
      )}

      <div className={styles.filtersRow}>
        <select className={styles.filterSelect} value={deviceFilter} onChange={(e) => setDeviceFilter(e.target.value)}>
          <option value="ALL">Todas las PCs</option>
          {uniqueDevices.map(([id, label]) => (
            <option key={id} value={id}>
              {label} ({id.slice(0, 6)})
            </option>
          ))}
        </select>

        <select className={styles.filterSelect} value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value as any)}>
          <option value="ALL">Todas las severidades</option>
          <option value="CRITICAL">CRITICAL</option>
          <option value="ERROR">ERROR</option>
          <option value="WARN">WARN</option>
          <option value="INFO">INFO</option>
        </select>

        <select className={styles.filterSelect} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as any)}>
          <option value="ALL">Todas las categorías</option>
          <option value="RUNTIME">RUNTIME</option>
          <option value="NETWORK">NETWORK</option>
          <option value="SUPABASE">SUPABASE</option>
          <option value="SYNC">SYNC</option>
          <option value="PRINTER">PRINTER</option>
          <option value="HEALTH">HEALTH</option>
        </select>

        <input
          type="text"
          className={styles.filterInput}
          placeholder="Buscar mensaje, módulo o PC..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />

        <button type="button" className="btn btn-secondary" onClick={loadLogs} disabled={isLoadingLogs}>
          <FontAwesomeIcon icon={faRotate} spin={isLoadingLogs} />
        </button>
      </div>

      <div className={styles.tableWrapper}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Fecha / Hora</th>
              <th>PC</th>
              <th>Nivel</th>
              <th>Categoría</th>
              <th>Módulo</th>
              <th>Mensaje</th>
              <th>Detalle</th>
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>
                  {isLoadingLogs ? 'Cargando registros...' : 'No hay registros que coincidan con los filtros.'}
                </td>
              </tr>
            ) : (
              logs.map((entry, idx) => (
                <tr key={entry.id || `${entry.created_at}-${idx}`}>
                  <td style={{ whiteSpace: 'nowrap', color: '#475569' }}>
                    {entry.created_at ? new Date(entry.created_at).toLocaleString('es-MX') : '-'}
                  </td>
                  <td style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                    {entry.device_label || entry.device_id.slice(0, 8)}
                  </td>
                  <td>
                    <span className={`${styles.sevBadge} ${styles[`sev${entry.severity}`]}`}>{entry.severity}</span>
                  </td>
                  <td>
                    <span className={styles.catBadge}>{entry.category}</span>
                  </td>
                  <td style={{ fontFamily: 'monospace', fontSize: '0.8rem' }}>{entry.module}</td>
                  <td className={styles.msgCell}>{entry.message}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0.3rem 0.55rem', fontSize: '0.78rem' }}
                      onClick={() => setSelectedLog(entry)}
                    >
                      <FontAwesomeIcon icon={faEye} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selectedLog && (
        <div className={styles.overlay} onClick={() => setSelectedLog(null)}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h4>
                <FontAwesomeIcon icon={faBug} /> Detalle del Registro ({selectedLog.severity})
              </h4>
              <button type="button" className={styles.closeBtn} onClick={() => setSelectedLog(null)}>
                <FontAwesomeIcon icon={faTimes} />
              </button>
            </div>

            <div className={styles.modalBody}>
              <div className={styles.metaGrid}>
                <div>
                  <strong>Terminal:</strong> {selectedLog.device_label} ({selectedLog.device_id.slice(0, 8)})
                </div>
                <div>
                  <strong>Fecha:</strong> {selectedLog.created_at ? new Date(selectedLog.created_at).toLocaleString('es-MX') : '-'}
                </div>
                <div>
                  <strong>Usuario:</strong> {selectedLog.user_email || 'N/A'} ({selectedLog.user_role || '-'})
                </div>
                <div>
                  <strong>Módulo:</strong> {selectedLog.module} · {selectedLog.category}
                </div>
              </div>

              <div>
                <strong>Mensaje:</strong>
                <p style={{ margin: '0.35rem 0 0', color: '#0f172a', fontSize: '0.9rem' }}>{selectedLog.message}</p>
              </div>

              {selectedLog.stack && (
                <div>
                  <strong>Stack Trace:</strong>
                  <pre className={styles.preBlock}>{selectedLog.stack}</pre>
                </div>
              )}

              <div>
                <strong>Contexto:</strong>
                <pre className={styles.preBlock}>{JSON.stringify(selectedLog.context || {}, null, 2)}</pre>
              </div>

              <div>
                <strong>Entorno de la PC:</strong>
                <pre className={styles.preBlock}>{JSON.stringify(selectedLog.env || {}, null, 2)}</pre>
              </div>
            </div>

            <div className={styles.modalFooter}>
              <button type="button" className="btn btn-secondary" onClick={() => handleCopyLog(selectedLog)}>
                <FontAwesomeIcon icon={faCopy} /> Copiar JSON
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setSelectedLog(null)}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={showPurgeConfirm}
        title="Limpiar Logs Antiguos"
        message="¿Deseas eliminar de Supabase los registros de logs con más de 7 días de antigüedad?"
        confirmText="Sí, Limpiar"
        cancelText="Cancelar"
        status="warning"
        onCancel={() => setShowPurgeConfirm(false)}
        onConfirm={handlePurgeOld}
      />
    </section>
  );
};
