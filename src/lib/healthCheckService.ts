import { supabase } from './supabase';
import { OfflineDB } from './offlineDb';
import { PrinterService } from './printerService';
import { systemLogService } from './systemLogService';

export type HealthStatus = 'OK' | 'WARN' | 'FAIL';

export interface HealthCheckItem {
  key: 'network' | 'supabase' | 'session' | 'offlineDb' | 'printer' | 'pwa';
  label: string;
  status: HealthStatus;
  summary: string;
  latencyMs?: number;
  details: Record<string, any>;
}

export interface HealthReport {
  timestamp: string;
  deviceId: string;
  deviceLabel: string;
  overall: HealthStatus;
  checks: HealthCheckItem[];
}

export const runSystemHealthCheck = async (saveSnapshot = false): Promise<HealthReport> => {
  const checks: HealthCheckItem[] = [];

  // 1. Red & Almacenamiento del Navegador
  const env = systemLogService.captureEnvironment();
  let storageQuota: { usedMB?: number; quotaMB?: number } = {};
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      storageQuota = {
        usedMB: est.usage ? Number((est.usage / (1024 * 1024)).toFixed(2)) : 0,
        quotaMB: est.quota ? Number((est.quota / (1024 * 1024)).toFixed(0)) : undefined,
      };
    }
  } catch {
    // noop
  }

  const conn = env.connection;
  const isSlowNet = conn && typeof conn.downlinkMbps === 'number' && conn.downlinkMbps <= 2;
  checks.push({
    key: 'network',
    label: 'Red y Navegador',
    status: !navigator.onLine ? 'FAIL' : isSlowNet ? 'WARN' : 'OK',
    summary: !navigator.onLine
      ? 'Sin conexión a Internet'
      : conn
        ? `Online (${conn.effectiveType || 'red'}, ~${conn.downlinkMbps ?? '?'} Mbps, RTT ${conn.rttMs ?? '?'} ms)`
        : 'Online (API NetworkInfo no soportada por este navegador)',
    details: { ...env, storageQuota },
  });

  // 2. Conectividad y Latencia Real hacia Supabase
  const dbStart = performance.now();
  try {
    const { error } = await supabase
      .from('configuracion_sistema')
      .select('id')
      .limit(1);
    const latency = Math.round(performance.now() - dbStart);

    if (error) {
      checks.push({
        key: 'supabase',
        label: 'Base de Datos (Supabase)',
        status: 'FAIL',
        summary: `Error al consultar Supabase: ${error.message}`,
        latencyMs: latency,
        details: { code: error.code, message: error.message },
      });
    } else {
      checks.push({
        key: 'supabase',
        label: 'Base de Datos (Supabase)',
        status: latency > 2500 ? 'WARN' : 'OK',
        summary: latency > 2500 ? `Respuesta lenta (${latency} ms)` : `Conectado (${latency} ms)`,
        latencyMs: latency,
        details: { latencyMs: latency },
      });
    }
  } catch (err: any) {
    const latency = Math.round(performance.now() - dbStart);
    checks.push({
      key: 'supabase',
      label: 'Base de Datos (Supabase)',
      status: 'FAIL',
      summary: `Fallo de red/timeout (${latency} ms): ${err?.message || 'Error'}`,
      latencyMs: latency,
      details: { error: err?.message, name: err?.name },
    });
  }

  // 3. Sesión Auth y Estado de Caja
  try {
    const { data: sessionData, error: authErr } = await supabase.auth.getSession();
    const cachedCajaRaw = localStorage.getItem('cache_caja');
    const cachedCaja = cachedCajaRaw ? JSON.parse(cachedCajaRaw) : null;
    const hasValidSession = !!sessionData?.session && !authErr;

    checks.push({
      key: 'session',
      label: 'Sesión y Caché de Caja',
      status: hasValidSession ? 'OK' : 'WARN',
      summary: hasValidSession
        ? `Sesión activa (${sessionData.session?.user?.email || 'usuario'}) · Caja en caché: ${cachedCaja?.id ? 'Sí' : 'No'}`
        : 'Sin sesión JWT activa o error de Auth',
      details: {
        hasSession: !!sessionData?.session,
        authError: authErr?.message || null,
        cachedCajaId: cachedCaja?.id || null,
        pendingSystemLogs: systemLogService.getPendingLogs().length,
      },
    });
  } catch (err: any) {
    checks.push({
      key: 'session',
      label: 'Sesión y Caché de Caja',
      status: 'FAIL',
      summary: `Error leyendo sesión: ${err?.message || 'Error'}`,
      details: { error: err?.message },
    });
  }

  // 4. Cola Offline (IndexedDB)
  try {
    const pending = await OfflineDB.getPending();
    checks.push({
      key: 'offlineDb',
      label: 'Cola Offline (IndexedDB)',
      status: pending.length > 0 ? 'WARN' : 'OK',
      summary:
        pending.length > 0
          ? `${pending.length} registro(s) pendientes de sincronizar`
          : 'IndexedDB operativa (0 pendientes)',
      details: {
        pendingCount: pending.length,
        items: pending.map((p) => ({ id: p.id, type: p.type, retryCount: p.retryCount, timestamp: p.timestamp })),
      },
    });
  } catch (err: any) {
    checks.push({
      key: 'offlineDb',
      label: 'Cola Offline (IndexedDB)',
      status: 'FAIL',
      summary: `Error accediendo a IndexedDB: ${err?.message || 'Error'}`,
      details: { error: err?.message },
    });
  }

  // 5. Agente Local de Impresión
  try {
    const settingsRaw = localStorage.getItem('printer_settings');
    const settings = settingsRaw ? JSON.parse(settingsRaw) : null;
    const ticketProxy = settings?.ticketPrinter?.connection === 'PROXY' ? settings?.ticketPrinter?.address : null;
    const zebraProxy = settings?.wristbandPrinter?.connection === 'PROXY' ? settings?.wristbandPrinter?.address : null;
    const proxyAddr = ticketProxy || zebraProxy;

    if (!settings) {
      checks.push({
        key: 'printer',
        label: 'Impresoras / Agente Local',
        status: 'WARN',
        summary: 'Sin configuración de impresoras en esta PC',
        details: { configured: false },
      });
    } else if (proxyAddr) {
      const health = await PrinterService.checkProxyHealth(proxyAddr);
      checks.push({
        key: 'printer',
        label: 'Impresoras / Agente Local',
        status: health.ok ? 'OK' : 'FAIL',
        summary: health.ok
          ? `Agente local activo en ${proxyAddr} (${health.printer || 'impresora lista'})`
          : `Agente local NO responde en ${proxyAddr}`,
        details: { proxyAddr, ...health, ticketConn: settings?.ticketPrinter?.connection, zebraConn: settings?.wristbandPrinter?.connection },
      });
    } else {
      checks.push({
        key: 'printer',
        label: 'Impresoras / Agente Local',
        status: 'OK',
        summary: `Modo directo (${settings?.ticketPrinter?.connection || 'WEBUSB'} / ${settings?.wristbandPrinter?.connection || 'WEBUSB'})`,
        details: { ticketConn: settings?.ticketPrinter?.connection, zebraConn: settings?.wristbandPrinter?.connection },
      });
    }
  } catch (err: any) {
    checks.push({
      key: 'printer',
      label: 'Impresoras / Agente Local',
      status: 'WARN',
      summary: `No se pudo verificar impresoras: ${err?.message || 'Error'}`,
      details: { error: err?.message },
    });
  }

  // 6. Estado PWA / Service Worker
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      const hasWaiting = !!reg?.waiting;
      checks.push({
        key: 'pwa',
        label: 'Versión / Caché PWA',
        status: hasWaiting ? 'WARN' : 'OK',
        summary: hasWaiting
          ? 'Hay una actualización pendiente en caché (conviene recargar)'
          : reg?.active
            ? 'Service Worker activo y al día'
            : 'Ejecutando sin Service Worker registrado',
        details: {
          hasRegistration: !!reg,
          hasWaitingUpdate: hasWaiting,
          scriptURL: reg?.active?.scriptURL || null,
        },
      });
    } else {
      checks.push({
        key: 'pwa',
        label: 'Versión / Caché PWA',
        status: 'OK',
        summary: 'Navegador sin Service Worker',
        details: { supported: false },
      });
    }
  } catch {
    checks.push({
      key: 'pwa',
      label: 'Versión / Caché PWA',
      status: 'WARN',
      summary: 'No se pudo consultar estado de Service Worker',
      details: {},
    });
  }

  const hasFail = checks.some((c) => c.status === 'FAIL');
  const hasWarn = checks.some((c) => c.status === 'WARN');
  const overall: HealthStatus = hasFail ? 'FAIL' : hasWarn ? 'WARN' : 'OK';

  const report: HealthReport = {
    timestamp: new Date().toISOString(),
    deviceId: systemLogService.getDeviceId(),
    deviceLabel: systemLogService.getDeviceLabel(),
    overall,
    checks,
  };

  if (saveSnapshot) {
    await systemLogService.log({
      severity: overall === 'FAIL' ? 'ERROR' : overall === 'WARN' ? 'WARN' : 'INFO',
      category: 'HEALTH',
      module: 'HealthCheck',
      message: `Chequeo de salud [${overall}]: ${checks.map((c) => `${c.key}=${c.status}`).join(', ')}`,
      context: { overall, checks },
      force: true,
    });
  }

  return report;
};
