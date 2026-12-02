import { supabase } from './supabase';

export type LogSeverity = 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL';
export type LogCategory = 'RUNTIME' | 'NETWORK' | 'SUPABASE' | 'SYNC' | 'PRINTER' | 'HEALTH';

export interface SystemLogEntry {
  id?: string;
  created_at?: string;
  device_id: string;
  device_label: string;
  user_id?: string | null;
  user_email?: string | null;
  user_role?: string | null;
  severity: LogSeverity;
  category: LogCategory;
  module: string;
  message: string;
  stack?: string | null;
  context?: Record<string, any>;
  env?: Record<string, any>;
}

export interface LogInput {
  severity: LogSeverity;
  category: LogCategory;
  module: string;
  message: string;
  stack?: string | null;
  context?: Record<string, any>;
  force?: boolean;
}

export interface LogQueryFilters {
  severity?: LogSeverity | 'ALL';
  category?: LogCategory | 'ALL';
  deviceId?: string | 'ALL';
  search?: string;
  limit?: number;
}

const DEVICE_ID_KEY = 'pekes_device_id';
const DEVICE_LABEL_KEY = 'pekes_device_label';
const PENDING_LOGS_KEY = 'pekes_pending_system_logs';
const LOCAL_HISTORY_KEY = 'pekes_recent_local_logs';
const MAX_PENDING_LOGS = 100;
const MAX_LOCAL_HISTORY = 60;
const DEDUP_WINDOW_MS = 10000;

const SYSTEM_LOG_COLUMNS =
  'id, created_at, device_id, device_label, user_id, user_email, user_role, severity, category, module, message, stack, context, env';

class SystemLogService {
  private userContext: { id?: string | null; email?: string | null; role?: string | null } = {};
  private recentHashes = new Map<string, number>();
  private isFlushing = false;
  private listeners: (() => void)[] = [];

  getDeviceId(): string {
    if (typeof window === 'undefined') return 'server';
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  }

  getDeviceLabel(): string {
    if (typeof window === 'undefined') return 'Server';
    const saved = localStorage.getItem(DEVICE_LABEL_KEY);
    if (saved && saved.trim()) return saved.trim();
    const ua = navigator.userAgent;
    if (ua.includes('Windows')) return 'PC Windows';
    if (ua.includes('Macintosh')) return 'Mac';
    if (ua.includes('Linux')) return 'Linux';
    return 'Terminal';
  }

  setDeviceLabel(label: string) {
    const clean = label.trim() || 'Terminal';
    localStorage.setItem(DEVICE_LABEL_KEY, clean);
    this.notifyListeners();
  }

  setUserContext(user: { id?: string | null; email?: string | null; role?: string | null } | null) {
    this.userContext = user ? { id: user.id || null, email: user.email || null, role: user.role || null } : {};
  }

  captureEnvironment(): Record<string, any> {
    if (typeof window === 'undefined') return {};
    const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
    const isStandalone = window.matchMedia ? window.matchMedia('(display-mode: standalone)').matches : false;
    return {
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      language: navigator.language,
      onLine: navigator.onLine,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      path: window.location.pathname,
      pwaStandalone: isStandalone,
      connection: conn
        ? {
            effectiveType: conn.effectiveType || null,
            downlinkMbps: conn.downlink ?? null,
            rttMs: conn.rtt ?? null,
          }
        : null,
    };
  }

  private readStorageArray(key: string): SystemLogEntry[] {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeStorageArray(key: string, items: SystemLogEntry[], maxItems: number) {
    try {
      const trimmed = items.slice(-maxItems);
      localStorage.setItem(key, JSON.stringify(trimmed));
    } catch {
      // Ignorar si localStorage está lleno
    }
  }

  private appendLocalHistory(entry: SystemLogEntry) {
    const current = this.readStorageArray(LOCAL_HISTORY_KEY);
    current.push(entry);
    this.writeStorageArray(LOCAL_HISTORY_KEY, current, MAX_LOCAL_HISTORY);
    this.notifyListeners();
  }

  private enqueuePending(entry: SystemLogEntry) {
    const pending = this.readStorageArray(PENDING_LOGS_KEY);
    pending.push(entry);
    this.writeStorageArray(PENDING_LOGS_KEY, pending, MAX_PENDING_LOGS);
    this.notifyListeners();
  }

  getPendingLogs(): SystemLogEntry[] {
    return this.readStorageArray(PENDING_LOGS_KEY);
  }

  getLocalHistory(): SystemLogEntry[] {
    return this.readStorageArray(LOCAL_HISTORY_KEY).slice().reverse();
  }

  onChange(cb: () => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  private notifyListeners() {
    this.listeners.forEach((cb) => {
      try {
        cb();
      } catch {
        // noop
      }
    });
  }

  private isDuplicate(input: LogInput): boolean {
    if (input.force) return false;
    const now = Date.now();
    const hash = `${input.severity}|${input.category}|${input.module}|${input.message.slice(0, 120)}`;
    const prev = this.recentHashes.get(hash);
    if (prev && now - prev < DEDUP_WINDOW_MS) {
      return true;
    }
    this.recentHashes.set(hash, now);
    if (this.recentHashes.size > 100) {
      for (const [k, ts] of this.recentHashes.entries()) {
        if (now - ts > DEDUP_WINDOW_MS) this.recentHashes.delete(k);
      }
    }
    return false;
  }

  async log(input: LogInput): Promise<void> {
    if (this.isDuplicate(input)) return;

    const entry: SystemLogEntry = {
      created_at: new Date().toISOString(),
      device_id: this.getDeviceId(),
      device_label: this.getDeviceLabel(),
      user_id: this.userContext.id || null,
      user_email: this.userContext.email || null,
      user_role: this.userContext.role || null,
      severity: input.severity,
      category: input.category,
      module: input.module,
      message: input.message.slice(0, 1000),
      stack: input.stack ? input.stack.slice(0, 4000) : null,
      context: input.context || {},
      env: this.captureEnvironment(),
    };

    this.appendLocalHistory(entry);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.enqueuePending(entry);
      return;
    }

    // No intentar insertar en modo entrenamiento ni sin sesión
    if (localStorage.getItem('modo_entrenamiento') === 'true') {
      return;
    }

    try {
      const { error } = await supabase.from('system_logs').insert([
        {
          created_at: entry.created_at,
          device_id: entry.device_id,
          device_label: entry.device_label,
          user_id: entry.user_id,
          user_email: entry.user_email,
          user_role: entry.user_role,
          severity: entry.severity,
          category: entry.category,
          module: entry.module,
          message: entry.message,
          stack: entry.stack,
          context: entry.context,
          env: entry.env,
        },
      ]);

      if (error) {
        this.enqueuePending(entry);
      }
    } catch {
      this.enqueuePending(entry);
    }
  }

  async flushPendingLogs(): Promise<{ sent: number; remaining: number }> {
    if (this.isFlushing || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return { sent: 0, remaining: this.getPendingLogs().length };
    }
    const pending = this.getPendingLogs();
    if (pending.length === 0) return { sent: 0, remaining: 0 };

    this.isFlushing = true;
    try {
      const payload = pending.map((e) => ({
        created_at: e.created_at || new Date().toISOString(),
        device_id: e.device_id,
        device_label: e.device_label,
        user_id: e.user_id || null,
        user_email: e.user_email || null,
        user_role: e.user_role || null,
        severity: e.severity,
        category: e.category,
        module: e.module,
        message: e.message,
        stack: e.stack || null,
        context: e.context || {},
        env: e.env || {},
      }));

      const { error } = await supabase.from('system_logs').insert(payload);
      if (error) {
        return { sent: 0, remaining: pending.length };
      }
      localStorage.removeItem(PENDING_LOGS_KEY);
      this.notifyListeners();
      return { sent: payload.length, remaining: 0 };
    } catch {
      return { sent: 0, remaining: pending.length };
    } finally {
      this.isFlushing = false;
    }
  }

  async fetchLogs(filters: LogQueryFilters = {}): Promise<{ logs: SystemLogEntry[]; fromCloud: boolean; error?: string }> {
    const limit = filters.limit || 50;
    try {
      let query = supabase
        .from('system_logs')
        .select(SYSTEM_LOG_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (filters.severity && filters.severity !== 'ALL') {
        query = query.eq('severity', filters.severity);
      }
      if (filters.category && filters.category !== 'ALL') {
        query = query.eq('category', filters.category);
      }
      if (filters.deviceId && filters.deviceId !== 'ALL') {
        query = query.eq('device_id', filters.deviceId);
      }
      if (filters.search && filters.search.trim()) {
        const term = filters.search.trim();
        query = query.or(`message.ilike.%${term}%,module.ilike.%${term}%,device_label.ilike.%${term}%`);
      }

      const { data, error } = await query;
      if (error) {
        return {
          logs: this.filterLocalLogs(filters),
          fromCloud: false,
          error: error.message,
        };
      }
      return { logs: (data || []) as SystemLogEntry[], fromCloud: true };
    } catch (err: any) {
      return {
        logs: this.filterLocalLogs(filters),
        fromCloud: false,
        error: err?.message || 'Error al consultar logs',
      };
    }
  }

  private filterLocalLogs(filters: LogQueryFilters): SystemLogEntry[] {
    const term = filters.search?.trim().toLowerCase() || '';
    return this.getLocalHistory().filter((item) => {
      if (filters.severity && filters.severity !== 'ALL' && item.severity !== filters.severity) return false;
      if (filters.category && filters.category !== 'ALL' && item.category !== filters.category) return false;
      if (filters.deviceId && filters.deviceId !== 'ALL' && item.device_id !== filters.deviceId) return false;
      if (term) {
        const hay = `${item.message} ${item.module} ${item.device_label}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }

  async purgeOldLogs(days = 7): Promise<number> {
    const cutoff = new Date(Date.now() - days * 86400000).toISOString();
    const { data, error } = await supabase
      .from('system_logs')
      .delete()
      .lt('created_at', cutoff)
      .select('id');

    if (error) throw error;
    return data?.length || 0;
  }

  subscribeRealtime(onInsert: (log: SystemLogEntry) => void): () => void {
    const channel = supabase
      .channel('system_logs_live')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'system_logs' },
        (payload) => {
          if (payload.new) {
            onInsert(payload.new as SystemLogEntry);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }
}

export const systemLogService = new SystemLogService();
