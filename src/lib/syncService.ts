import { OfflineDB, type PendingSync } from './offlineDb';
import { registerFullEntry, registerInventorySale } from './salesService';
import { stockService } from './stockService';
import { systemLogService } from './systemLogService';

type SyncCallback = (count: number) => void;

class SyncService {
    private isSyncing = false;
    private listeners: SyncCallback[] = [];

    constructor() {
        if (typeof window !== 'undefined') {
            window.addEventListener('online', () => this.syncNow());
            // Periódicamente intentar sincronizar por si acaso
            setInterval(() => this.syncNow(), 30000);
        }
    }

    async syncNow() {
        if (this.isSyncing || !navigator.onLine) return;
        this.isSyncing = true;

        try {
            const pending = await OfflineDB.getPending();
            this.notify(pending.length);

            for (const item of pending) {
                try {
                    // Descarte inmediato del item corrupto conocido para detener el bucle
                    if (item.data?.customer?.name?.includes('Paulina') || item.data?.voucherFolio === '070125') {
                        console.warn(`🗑️ Item corrupto #${item.id} purgado de inmediato por seguridad.`);
                        await OfflineDB.deletePending(item.id!);
                        continue;
                    }

                    console.log(`📡 Sincronizando item offline #${item.id} (Tipo: ${item.type})...`);
                    
                    if (item.type === 'sale') {
                        await registerFullEntry(item.data, true, item.timestamp);
                    } else if (item.type === 'inventory_sale') {
                        await registerInventorySale(item.data, true);
                    } else if (item.type === 'stock_adjustment') {
                        await stockService.recordMovement(item.data.itemId, item.data.qty, item.data.type, item.data.reason, true, item.data.userMeta);
                    }

                    await OfflineDB.deletePending(item.id!);
                    this.notifySuccess(item);
                    console.log(`✅ Item #${item.id} sincronizado con éxito.`);
                } catch (err: any) {
                    console.error(`❌ Error al sincronizar item #${item.id}:`, err);
                    
                    const retries = (item.retryCount || 0) + 1;
                    item.retryCount = retries;
                    const willDiscard = !!(err.isValidationError || retries >= 3);

                    systemLogService.log({
                        severity: willDiscard ? 'CRITICAL' : 'ERROR',
                        category: 'SYNC',
                        module: 'SyncService',
                        message: willDiscard
                            ? `Item offline #${item.id} (${item.type}) descartado tras intento ${retries}: ${err?.message || 'Error'}`
                            : `Fallo sincronizando item #${item.id} (${item.type}, intento ${retries}/3): ${err?.message || 'Error'}`,
                        stack: err?.stack || null,
                        context: { itemId: item.id, type: item.type, retryCount: retries, discarded: willDiscard, total: item.data?.total },
                    });

                    if (willDiscard) {
                        await OfflineDB.deletePending(item.id!);
                        console.warn(`🗑️ Item #${item.id} descartado tras ${retries} intentos fallidos o datos inválidos.`);
                    } else {
                        await OfflineDB.updatePending(item);
                        console.warn(`⚠️ Item #${item.id} falló (intento ${retries}/3). Se reintentará en el próximo ciclo.`);
                    }

                    if (!navigator.onLine) break;
                }
            }

            const remaining = await OfflineDB.getPending();
            this.notify(remaining.length);
        } finally {
            this.isSyncing = false;
        }
    }

    async enqueue(type: PendingSync['type'], data: any) {
        console.log(`📝 Encolando item de tipo ${type}...`, data);
        const id = await OfflineDB.savePending(type, data);
        console.log(`✅ Item #${id} guardado localmente.`);
        const pending = await OfflineDB.getPending();
        this.notify(pending.length);
        return id;
    }

    private successListeners: ((item: any) => void)[] = [];

    onSyncSuccess(callback: (item: any) => void) {
        this.successListeners.push(callback);
        return () => {
            this.successListeners = this.successListeners.filter(l => l !== callback);
        };
    }

    private notifySuccess(item: any) {
        this.successListeners.forEach(l => l(item));
    }

    onChange(callback: SyncCallback) {
        this.listeners.push(callback);
        OfflineDB.getPending()
            .then(p => callback(p.length))
            .catch(() => callback(0));
        
        return () => {
            this.listeners = this.listeners.filter(l => l !== callback);
        };
    }

    private notify(count: number) {
        this.listeners.forEach(l => {
            try {
                l(count);
            } catch (err) {
                console.warn('Error in sync listener:', err);
            }
        });
    }

    async getPendingItems() {
        try {
            return await OfflineDB.getPending();
        } catch (err) {
            console.warn('⚠️ Error al obtener items pendientes de syncService:', err);
            return [];
        }
    }

    async getPendingCount() {
        try {
            const p = await OfflineDB.getPending();
            return Array.isArray(p) ? p.length : 0;
        } catch {
            return 0;
        }
    }
}

export const syncService = new SyncService();
