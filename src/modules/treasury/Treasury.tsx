import React, { useState, useEffect } from 'react';
import styles from './Treasury.module.css';
import { getActiveSession, openCash, closeCash, getTransactionsSummary, recordExpense, getExpenses, type CashSession, type Expense, getShiftTransactions, cancelTransaction, getShiftProductsSoldSummary, getLastSessions } from '../../lib/treasuryService';
import { ReportService } from '../../lib/reportService';
import { useToast } from '../../components/Toast';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCashRegister, faLock, faLockOpen, faCheckCircle, faExclamationTriangle, faMoneyBillWave, faCreditCard, faMinusCircle, faCartArrowDown, faReceipt, faShieldAlt, faTicketAlt, faBan, faTimes, faSpinner, faEye, faPrint } from '@fortawesome/free-solid-svg-icons';
import { AuthPinModal } from '../../components/AuthPinModal';
import type { UserProfile } from '../../lib/authService';
import { PrinterService } from '../../lib/printerService';
import { formatTime12H } from '../../lib/dateUtils';
import { numeroALetras } from '../../lib/numberUtils';

const formatMoney = (val: string) => {
    const clean = val.replace(/\D/g, '');
    if (!clean) return '';
    return new Intl.NumberFormat('es-MX').format(parseInt(clean));
};

const getNumericAmount = (val: string) => {
    return Number(val.replace(/,/g, '')) || 0;
};

interface TreasuryProps {
    user: UserProfile | null;
    onCancel: () => void;
}

export const Treasury: React.FC<TreasuryProps> = ({ user, onCancel }) => {
    const { showToast } = useToast();
    const [activeSession, setActiveSession] = useState<CashSession | null>(null);
    const [summary, setSummary] = useState({ efectivo: 0, tarjeta: 0, transferencia: 0, gastos: 0, total: 0, cancelados_monto: 0, cancelados_count: 0 });
    const [expenses, setExpenses] = useState<Expense[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [montoApertura, setMontoApertura] = useState('');
    const [obs, setObs] = useState('');

    // Modal Gastos
    const [showExpenseModal, setShowExpenseModal] = useState(false);
    const [expenseMonto, setExpenseMonto] = useState('');
    const [expenseDesc, setExpenseDesc] = useState('');
    const [hasTicket, setHasTicket] = useState(false);
    const [showAuthModal, setShowAuthModal] = useState(false);
    const [authActionPayload] = useState<{type: 'expense' | 'cancel_ticket', data?: any} | null>(null);
    const [authorizer, setAuthorizer] = useState<UserProfile | null>(null);
    const [isSavingExpense, setIsSavingExpense] = useState(false);
    const [movementType, setMovementType] = useState<'egreso' | 'ingreso'>('egreso');

    // Modal de motivo de cancelación de ticket
    const [showCancelReasonModal, setShowCancelReasonModal] = useState(false);
    const [cancelReasonText, setCancelReasonText] = useState('');
    const [cancelPayload, setCancelPayload] = useState<{ txId: string; managerName: string } | null>(null);

    // Tickets Modal
    const [showTicketsModal, setShowTicketsModal] = useState(false);
    const [shiftTransactions, setShiftTransactions] = useState<any[]>([]);
    const [activeTab, setActiveTab] = useState<'todos' | 'accesos' | 'pos' | 'cancelados'>('todos');

    const loadData = async () => {
        setIsLoading(true);
        try {
            const session = await getActiveSession();
            setActiveSession(session);

            if (session) {
                const [transSummary, expensesData] = await Promise.all([
                    getTransactionsSummary(session.fecha_apertura, session.id),
                    getExpenses(session.id)
                ]);
                setSummary(transSummary);
                setExpenses(expensesData);
            }
        } catch (error) {
            console.error(error);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        loadData();
    }, []);

    const loadShiftTransactions = async (sessionId: string) => {
        try {
            const txs = await getShiftTransactions(sessionId);
            setShiftTransactions(txs);
        } catch(e) { console.error('Error cargando transacciones', e); }
    };

    const handleOpenTickets = async () => {
        if(activeSession) {
            await loadShiftTransactions(activeSession.id);
            setShowTicketsModal(true);
        }
    };

    const handleRequestCancel = (tx: any) => {
        // NIP eliminado: Abrir modal de motivo directamente para cualquier usuario
        setCancelPayload({ txId: tx.id, managerName: user?.email || 'admin' });
        setCancelReasonText('');
        setShowCancelReasonModal(true);
    };

    const executeCancelTicket = async (txId: string, managerName: string) => {
        // Abrir el modal de motivo (se llama desde onAuthorized también)
        setCancelPayload({ txId, managerName });
        setCancelReasonText('');
        setShowCancelReasonModal(true);
    };

    const handleViewTicket = (tx: any) => {
        let items = [];
        if (tx.sesiones && tx.sesiones.length > 0) {
            items = tx.sesiones.map((s: any) => ({
                nombre: s.ninos?.nombre || 'Acceso',
                precio: tx.total / tx.sesiones.length,
                cantidad: 1,
                importe: tx.total / tx.sesiones.length
            }));
        } else {
            items = [{
                nombre: 'Venta POS / General',
                precio: tx.total,
                cantidad: 1,
                importe: tx.total
            }];
        }
        
        const payload = {
            folio: tx.id.substring(0,8).toUpperCase(),
            items: items,
            subtotal: tx.total,
            iva: 0,
            total: tx.total,
            paymentMethod: tx.metodo_pago,
            staffEmail: user?.email || 'admin@mundodepekes.com'
        };
        const original = PrinterService.formatGenericPOSTicket(payload, false);
        const copia = PrinterService.formatGenericPOSTicket(payload, true);
        
        // Enviamos dos trabajos de impresión separados
        PrinterService.printRaw(original, 'TICKET');
        PrinterService.printRaw(copia, 'TICKET');
    };

    const confirmCancelTicket = async () => {
        if (!cancelReasonText.trim() || !cancelPayload) return;
        setShowCancelReasonModal(false);
        setIsLoading(true);
        try {
            await cancelTransaction(cancelPayload.txId, cancelPayload.managerName, cancelReasonText);
            showToast('Ticket y sesiones anuladas correctamente', 'success');
            if (activeSession) await loadShiftTransactions(activeSession.id);
            await loadData();
        } catch(e) {
            showToast('No se pudo anular la transacción', 'error');
        } finally {
            setIsLoading(false);
            setCancelPayload(null);
            setCancelReasonText('');
        }
    };

    const handleOpen = async () => {
        const monto = getNumericAmount(montoApertura);
        if (!montoApertura || isNaN(monto)) return showToast('Ingrese un monto válido', 'warning', 'Atención');
        
        setIsLoading(true);
        try {
            await openCash(monto);
            showToast('Caja abierta correctamente', 'success', 'Operación Exitosa');
            await loadData();
        } catch (error) {
            showToast('Error al intentar abrir la caja. Consulte al administrador.', 'error', 'Error Sistema');
        } finally {
            setIsLoading(false);
        }
    };

    const [showCloseModal, setShowCloseModal] = useState(false);
    const [isConfirmingClose, setIsConfirmingClose] = useState(false);
    const [montoRealEfectivo, setMontoRealEfectivo] = useState('');
    const [montoRealTarjeta, setMontoRealTarjeta] = useState('');
    const [montoRealTransferencia, setMontoRealTransferencia] = useState('');
    const [lastClosedSession, setLastClosedSession] = useState<CashSession | null>(null);
    const [isReprintingLast, setIsReprintingLast] = useState(false);

    useEffect(() => {
        if (!activeSession) {
            getLastSessions(5)
                .then(list => {
                    const closed = list.find(s => s.estado !== 'abierta' && s.fecha_cierre) || null;
                    setLastClosedSession(closed);
                })
                .catch(() => {});
        }
    }, [activeSession]);

    const handleReprintLastClosure = async () => {
        if (!lastClosedSession) return;
        setIsReprintingLast(true);
        try {
            const [lastSummary, lastExpenses, lastProducts] = await Promise.all([
                getTransactionsSummary(lastClosedSession.fecha_apertura, lastClosedSession.id),
                getExpenses(lastClosedSession.id),
                getShiftProductsSoldSummary(lastClosedSession.fecha_apertura, lastClosedSession.fecha_cierre)
            ]);

            const esperadoEfectivo = (Number(lastSummary.efectivo) || 0) + Number(lastClosedSession.monto_inicial) - (Number(lastSummary.gastos) || 0);
            const realEfectivo = Number(lastClosedSession.monto_final_real) || 0;
            const esperadoTarjeta = Number(lastSummary.tarjeta) || 0;
            const realTarjeta = Number(lastClosedSession.monto_final_tarjeta_real) || 0;

            const arqueoTicketData = {
                folio: lastClosedSession.id.substring(0, 8).toUpperCase(),
                fechaApertura: new Date(lastClosedSession.fecha_apertura).toLocaleString(),
                fechaCierre: lastClosedSession.fecha_cierre ? new Date(lastClosedSession.fecha_cierre).toLocaleString() : new Date().toLocaleString(),
                staffEmail: user?.email || 'admin',
                montoInicial: Number(lastClosedSession.monto_inicial) || 0,
                ventasEfectivo: Number(lastSummary.efectivo) || 0,
                ventasTarjeta: esperadoTarjeta,
                ventasTransferencia: Number(lastSummary.transferencia) || 0,
                totalGastos: Number(lastSummary.gastos) || 0,
                gastos: lastExpenses.map(e => ({ concepto: e.descripcion, monto: e.monto })),
                esperadoEfectivo,
                realEfectivo,
                esperadoTarjeta,
                realTarjeta,
                diferenciaEfectivo: realEfectivo - esperadoEfectivo,
                diferenciaTarjeta: realTarjeta - esperadoTarjeta,
                totalVentas: (Number(lastSummary.efectivo) || 0) + esperadoTarjeta + (Number(lastSummary.transferencia) || 0),
                ventasNetas: Number(lastSummary.total) || 0,
                productosVendidos: lastProducts
            };

            const ticketRaw = PrinterService.formatArqueoTicket(arqueoTicketData);
            await PrinterService.printRaw(ticketRaw, 'TICKET');
            showToast(`Último corte reimpreso (${lastProducts.length} productos incluidos).`, 'success', 'Ticket Reimpreso');
        } catch (err: any) {
            console.error('Error al reimprimir último corte:', err);
            showToast(err?.message || 'No se pudo reimprimir el último corte.', 'error');
        } finally {
            setIsReprintingLast(false);
        }
    };

    const handleProceedToConfirmation = () => {
        if (!activeSession) return;
        const realEfectivo = getNumericAmount(montoRealEfectivo);
        const realTarjeta = getNumericAmount(montoRealTarjeta);
        const realTransferencia = montoRealTransferencia ? getNumericAmount(montoRealTransferencia) : 0;
        
        if (!montoRealEfectivo || isNaN(realEfectivo)) return showToast('Ingrese el monto físico de efectivo.', 'warning', 'Arqueo Erróneo');
        if (!montoRealTarjeta || isNaN(realTarjeta)) return showToast('Ingrese el monto total en vouchers de tarjeta.', 'warning', 'Arqueo Erróneo');
        if ((summary.transferencia || 0) > 0 && !montoRealTransferencia) return showToast('Ingrese el monto total verificado en transferencias.', 'warning', 'Arqueo Erróneo');
        if (isNaN(realTransferencia)) return showToast('Monto de transferencias inválido.', 'warning', 'Arqueo Erróneo');

        setIsConfirmingClose(true);
    };

    const handleClose = async () => {
        if (!activeSession) return;
        const realEfectivo = getNumericAmount(montoRealEfectivo);
        const realTarjeta = getNumericAmount(montoRealTarjeta);
        const realTransferencia = montoRealTransferencia ? getNumericAmount(montoRealTransferencia) : 0;
        
        if (!montoRealEfectivo || isNaN(realEfectivo)) return showToast('Ingrese el monto físico de efectivo.', 'warning', 'Arqueo Erróneo');
        if (!montoRealTarjeta || isNaN(realTarjeta)) return showToast('Ingrese el monto total en vouchers de tarjeta.', 'warning', 'Arqueo Erróneo');
        if ((summary.transferencia || 0) > 0 && !montoRealTransferencia) return showToast('Ingrese el monto total verificado en transferencias.', 'warning', 'Arqueo Erróneo');
        if (isNaN(realTransferencia)) return showToast('Monto de transferencias inválido.', 'warning', 'Arqueo Erróneo');

        setIsLoading(true);
        try {
            const { estado: estadoFinal } = await closeCash(activeSession.id, {
                efectivo: summary.efectivo,
                tarjeta: summary.tarjeta,
                transferencia: summary.transferencia || 0,
                realEfectivo: realEfectivo,
                realTarjeta: realTarjeta,
                realTransferencia: realTransferencia,
                obs: obs
            });
            
            // Generar reporte automático al cerrar
            const closingSession: CashSession = {
                ...activeSession,
                monto_final_real: realEfectivo,
                monto_final_tarjeta_real: realTarjeta,
                monto_final_transferencia_esperado: summary.transferencia || 0,
                monto_final_transferencia_real: realTransferencia,
                estado: estadoFinal
            };
            await ReportService.generateClosureReport(closingSession, summary, 'PDF');
            
            // Imprimir Ticket Físico de Arqueo
            try {
                let ticketProducts: any[] = [];
                try {
                    if (activeSession.fecha_apertura) {
                        ticketProducts = await getShiftProductsSoldSummary(activeSession.fecha_apertura);
                    }
                } catch (err) {
                    console.error('Error fetching products for closure ticket:', err);
                }

                const arqueoTicketData = {
                    folio: activeSession.id.substring(0, 8).toUpperCase(),
                    fechaApertura: new Date(activeSession.fecha_apertura).toLocaleString(),
                    fechaCierre: new Date().toLocaleString(),
                    staffEmail: user?.email || 'admin',
                    montoInicial: activeSession.monto_inicial,
                    ventasEfectivo: summary.efectivo,
                    ventasTarjeta: summary.tarjeta,
                    ventasTransferencia: summary.transferencia || 0,
                    gastos: expenses.map(e => ({ concepto: e.descripcion, monto: e.monto })),
                    totalGastos: summary.gastos,
                    esperadoEfectivo: summary.efectivo + activeSession.monto_inicial - summary.gastos,
                    realEfectivo: realEfectivo,
                    esperadoTarjeta: summary.tarjeta,
                    realTarjeta: realTarjeta,
                    diferenciaEfectivo: realEfectivo - (summary.efectivo + activeSession.monto_inicial - summary.gastos),
                    diferenciaTarjeta: realTarjeta - summary.tarjeta,
                    totalVentas: summary.efectivo + summary.tarjeta + (summary.transferencia || 0),
                    ventasNetas: summary.total,
                    productosVendidos: ticketProducts
                };
                const ticketRaw = PrinterService.formatArqueoTicket(arqueoTicketData);
                await PrinterService.printRaw(ticketRaw, 'TICKET');
            } catch (printErr) {
                console.error('Error al imprimir ticket de arqueo:', printErr);
            }

            showToast('Caja cerrada correctamente. Ticket y PDF generados.', 'success', 'Arqueo Finalizado');
            setObs('');
            setMontoRealEfectivo('');
            setMontoRealTarjeta('');
            setShowCloseModal(false);
            setIsConfirmingClose(false);
            await loadData();
        } catch (error) {
            showToast('No se pudo completar el cierre de caja.', 'error', 'Error Técnico');
        } finally {
            setIsLoading(false);
        }
    };

    const handleRecordExpense = async () => {
        const monto = getNumericAmount(expenseMonto);
        if (!monto || !expenseDesc) {
            return showToast(
                movementType === 'ingreso' ? 'Ingrese monto y concepto de la entrada' : 'Ingrese monto y concepto del gasto', 
                'warning'
            );
        }

        const finalMonto = movementType === 'ingreso' ? -monto : monto;
        const categoria = movementType === 'ingreso' ? 'Otros' : 'Insumos';

        setIsSavingExpense(true);
        try {
            await recordExpense(finalMonto, expenseDesc, hasTicket, authorizer?.email || 'Gerente', categoria);
            showToast(
                movementType === 'ingreso' ? 'Entrada registrada y autorizada' : 'Gasto registrado y autorizado', 
                'success'
            );
            setExpenseMonto('');
            setExpenseDesc('');
            setHasTicket(false);
            setAuthorizer(null);
            setShowExpenseModal(false);
            await loadData();
        } catch (error) {
            showToast(
                movementType === 'ingreso' ? 'No se pudo registrar la entrada' : 'No se pudo registrar el gasto', 
                'error'
            );
        } finally {
            setIsSavingExpense(false);
        }
    };

    if (!activeSession && !isLoading) {
        return (
            <div className={styles.cashClosedNotice}>
                <div className={styles.premiumLockCard}>
                    <div className={styles.lockIconCircle}>
                        <FontAwesomeIcon icon={faLock} />
                    </div>
                    <h2>Caja Cerrada</h2>
                    {user?.role === 'cajero' ? (
                        <>
                            <p>No hay un turno activo. Comuníquese con el administrador para abrir la caja antes de iniciar operaciones.</p>
                            {lastClosedSession && (
                                <button
                                    type="button"
                                    className={styles.secondaryNavBtn}
                                    onClick={handleReprintLastClosure}
                                    disabled={isReprintingLast}
                                    style={{ marginTop: '0.5rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                                >
                                    <FontAwesomeIcon icon={isReprintingLast ? faSpinner : faPrint} spin={isReprintingLast} />
                                    {isReprintingLast ? 'Reimprimiendo...' : 'Reimprimir Último Corte'}
                                </button>
                            )}
                            <button className={styles.secondaryNavBtn} onClick={onCancel} style={{ marginTop: '0.5rem' }}>
                                Volver al Dashboard
                            </button>
                        </>
                    ) : (
                        <div className={styles.quickOpenForm}>
                            <label>FONDO INICIAL EN CAJA</label>
                            <div className={styles.openInputGroup}>
                                <span>$</span>
                                <input 
                                    type="text" 
                                    value={montoApertura} 
                                    onChange={(e) => setMontoApertura(formatMoney(e.target.value))}
                                    onFocus={(e) => e.target.select()}
                                    placeholder="0.00"
                                />
                            </div>
                            <button 
                                className={styles.openCashBtn} 
                                onClick={handleOpen}
                                disabled={isLoading}
                            >
                                {isLoading ? <FontAwesomeIcon icon={faSpinner} spin /> : 'Abrir Turno Ahora'}
                            </button>
                            {lastClosedSession && (
                                <button
                                    type="button"
                                    className={styles.secondaryNavBtn}
                                    onClick={handleReprintLastClosure}
                                    disabled={isReprintingLast}
                                    style={{ marginTop: '0.75rem', width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                                >
                                    <FontAwesomeIcon icon={isReprintingLast ? faSpinner : faPrint} spin={isReprintingLast} />
                                    {isReprintingLast ? 'Reimprimiendo...' : 'Reimprimir Último Corte'}
                                </button>
                            )}
                            <button className={styles.secondaryNavBtn} onClick={onCancel}>
                                Volver al Dashboard
                            </button>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    const totalSalidas = expenses.filter(e => e.monto > 0).reduce((acc, e) => acc + e.monto, 0);
    const totalEntradas = expenses.filter(e => e.monto < 0).reduce((acc, e) => acc + Math.abs(e.monto), 0);

    return (
        <div className={styles.container}>
            <header className={styles.header}>
                <div className={styles.headerTitle}>
                    <h2><FontAwesomeIcon icon={faMoneyBillWave} /> Caja / Ventas</h2>
                    <span className={styles.badgeOpen}><FontAwesomeIcon icon={faLockOpen} /> Turno Abierto</span>
                </div>
                <div className={styles.sessionMeta}>
                    Iniciado el {activeSession ? new Date(activeSession.fecha_apertura).toLocaleDateString() : ''} a las {activeSession ? formatTime12H(activeSession.fecha_apertura) : ''}
                </div>
            </header>

            <div className={styles.mainGrid}>
                <section className={styles.summaryCard}>
                    <div className={styles.cardHeader}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                            <h3>Arqueo de Turno</h3>
                        </div>
                        <span className={styles.montoInicial}>Fondo: ${activeSession?.monto_inicial.toFixed(2)}</span>
                    </div>

                    <div className={styles.metricsGrid}>
                        <div className={styles.metricItem}>
                            <div className={styles.metricIcon} style={{ background: '#dcfce7', color: '#166534' }}>
                                <FontAwesomeIcon icon={faMoneyBillWave} />
                            </div>
                            <div className={styles.metricInfo}>
                                <span>Ventas Efectivo</span>
                                <strong className={user?.role === 'cajero' || user?.role === 'gerente' ? styles.blurredAmount : ''}>${summary.efectivo.toFixed(2)}</strong>
                            </div>
                        </div>
                        <div className={styles.metricItem}>
                            <div className={styles.metricIcon} style={{ background: '#e0f2fe', color: '#075985' }}>
                                <FontAwesomeIcon icon={faCreditCard} />
                            </div>
                            <div className={styles.metricInfo}>
                                <span>Ventas Tarjeta</span>
                                <strong className={user?.role === 'cajero' || user?.role === 'gerente' ? styles.blurredAmount : ''}>${summary.tarjeta.toFixed(2)}</strong>
                            </div>
                        </div>
                        <div className={styles.metricItem}>
                            <div className={styles.metricIcon} style={{ background: '#f3e8ff', color: '#6b21a8' }}>
                                <FontAwesomeIcon icon={faMoneyBillWave} />
                            </div>
                            <div className={styles.metricInfo}>
                                <span>Transferencias</span>
                                <strong className={user?.role === 'cajero' || user?.role === 'gerente' ? styles.blurredAmount : ''}>${(summary.transferencia || 0).toFixed(2)}</strong>
                            </div>
                        </div>
                        <div className={styles.metricItem} style={{ borderLeft: '4px solid #10b981' }}>
                            <div className={styles.metricIcon} style={{ background: '#ccfbf1', color: '#115e59' }}>
                                <FontAwesomeIcon icon={faMoneyBillWave} />
                            </div>
                            <div className={styles.metricInfo}>
                                <span>Entradas / Refuerzos</span>
                                <strong>+${totalEntradas.toFixed(2)}</strong>
                            </div>
                        </div>
                        <div className={styles.metricItem} style={{ borderLeft: '4px solid #ef4444' }}>
                            <div className={styles.metricIcon} style={{ background: '#fef2f2', color: '#991b1b' }}>
                                <FontAwesomeIcon icon={faMinusCircle} />
                            </div>
                            <div className={styles.metricInfo}>
                                <span>Gastos / Salidas</span>
                                <strong>-${totalSalidas.toFixed(2)}</strong>
                            </div>
                        </div>
                    </div>
 
                    <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem', marginBottom: '1.5rem' }}>
                        <button 
                            className={styles.expenseActionBtn} 
                            style={{ flex: 1, background: '#f8fafc', color: '#0f172a', border: '1px solid #e2e8f0', margin: '0' }}
                            onClick={handleOpenTickets}
                        >
                            <FontAwesomeIcon icon={faTicketAlt} style={{ color: '#3b82f6' }} /> CONSULTAR TICKETS
                        </button>
                        <button 
                            className={styles.expenseActionBtn} 
                            style={{ flex: 1, margin: '0' }}
                            onClick={() => { 
                                setAuthorizer(user);
                                setMovementType('egreso');
                                setShowExpenseModal(true);
                            }}
                        >
                            <FontAwesomeIcon icon={faShieldAlt} /> REGISTRAR MOVIMIENTO
                        </button>
                    </div>
 
                    <div className={styles.totalSection}>
                        <div className={styles.totalRow}>
                            <span>Ingresos Totales (Ventas):</span>
                            <span className={user?.role === 'cajero' || user?.role === 'gerente' ? styles.blurredAmount : ''}>${(summary.efectivo + summary.tarjeta + (summary.transferencia || 0)).toFixed(2)}</span>
                        </div>
                        {totalEntradas > 0 && (
                            <div className={styles.totalRow} style={{ color: '#10b981' }}>
                                <span>Entradas de Efectivo (Refuerzos):</span>
                                <span>+${totalEntradas.toFixed(2)}</span>
                            </div>
                        )}
                        <div className={styles.totalRow} style={{ color: '#dc2626' }}>
                            <span>Egresos Totales (Gastos):</span>
                            <span>-${totalSalidas.toFixed(2)}</span>
                        </div>
                        <div className={styles.totalRow + ' ' + styles.finalTotal}>
                            <span>Saldo Neto en Caja:</span>
                            <strong className={user?.role === 'cajero' || user?.role === 'gerente' ? styles.blurredAmount : ''}>${(activeSession ? activeSession.monto_inicial + summary.efectivo + summary.tarjeta + (summary.transferencia || 0) + totalEntradas - totalSalidas : 0).toFixed(2)}</strong>
                        </div>
                        {summary.cancelados_count > 0 && (
                            <div className={styles.cancelledSummary}>
                                <FontAwesomeIcon icon={faBan} /> {summary.cancelados_count} operaciones anuladas por un total de <strong>${summary.cancelados_monto.toFixed(2)}</strong> (Informativo)
                            </div>
                        )}
                    </div>

                    <div className={styles.obsSection}>
                        <label>Observaciones de Cierre</label>
                        <textarea 
                            placeholder="Anomalías, notas de efectivo, etc."
                            value={obs}
                            onChange={(e) => setObs(e.target.value)}
                        />
                    </div>

                    <button 
                        className={styles.closeBtn} 
                        onClick={() => { setIsConfirmingClose(false); setShowCloseModal(true); }} 
                        disabled={isLoading}
                    >
                        <FontAwesomeIcon icon={faCheckCircle} /> Finalizar Turno y Cerrar Caja
                    </button>

                    {showCloseModal && activeSession && (
                        <div className={styles.modalOverlay} onClick={() => { setShowCloseModal(false); setIsConfirmingClose(false); }}>
                            <div className={styles.modalContent} onClick={e => e.stopPropagation()}>
                                {isConfirmingClose ? (
                                    <div>
                                        <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
                                            <div style={{ background: 'rgba(59, 130, 246, 0.1)', color: '#2563eb', width: '48px', height: '48px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 0.75rem', fontSize: '1.25rem' }}>
                                                <FontAwesomeIcon icon={faShieldAlt} />
                                            </div>
                                            <h3 style={{ margin: '0 0 0.25rem 0', fontSize: '1.25rem', color: '#0f172a' }}>Verifica tu Conteo Físico</h3>
                                            <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748b' }}>
                                                Revisa con atención que las cantidades que capturaste coincidan con lo que contaste en físico:
                                            </p>
                                        </div>

                                        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '1.25rem', marginBottom: '1.25rem' }}>
                                            <div style={{ marginBottom: '1rem' }}>
                                                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                                    <FontAwesomeIcon icon={faMoneyBillWave} style={{ color: '#10b981' }} /> Efectivo Físico Declarado:
                                                </span>
                                                <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#0f172a', margin: '0.2rem 0' }}>
                                                    ${getNumericAmount(montoRealEfectivo).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </div>
                                                <div style={{ fontSize: '0.85rem', color: '#2563eb', fontWeight: 600, fontStyle: 'italic', background: 'rgba(37, 99, 235, 0.05)', padding: '0.35rem 0.6rem', borderRadius: '6px', borderLeft: '3px solid #2563eb' }}>
                                                    {numeroALetras(getNumericAmount(montoRealEfectivo))}
                                                </div>
                                            </div>

                                            <hr style={{ border: 'none', borderTop: '1px dashed #cbd5e1', margin: '0.75rem 0' }} />

                                            <div>
                                                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                                    <FontAwesomeIcon icon={faCreditCard} style={{ color: '#6366f1' }} /> Vouchers de Tarjeta (Total):
                                                </span>
                                                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a', margin: '0.2rem 0' }}>
                                                    ${getNumericAmount(montoRealTarjeta).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </div>
                                                <div style={{ fontSize: '0.85rem', color: '#6366f1', fontWeight: 600, fontStyle: 'italic', background: 'rgba(99, 102, 241, 0.05)', padding: '0.35rem 0.6rem', borderRadius: '6px', borderLeft: '3px solid #6366f1' }}>
                                                    {numeroALetras(getNumericAmount(montoRealTarjeta))}
                                                </div>
                                            </div>

                                            <hr style={{ border: 'none', borderTop: '1px dashed #cbd5e1', margin: '0.75rem 0' }} />

                                            <div>
                                                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                                    <FontAwesomeIcon icon={faMoneyBillWave} style={{ color: '#8b5cf6' }} /> Transferencias Declaradas:
                                                </span>
                                                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a', margin: '0.2rem 0' }}>
                                                    ${(montoRealTransferencia ? getNumericAmount(montoRealTransferencia) : 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </div>
                                                <div style={{ fontSize: '0.85rem', color: '#7c3aed', fontWeight: 600, fontStyle: 'italic', background: 'rgba(139, 92, 246, 0.06)', padding: '0.35rem 0.6rem', borderRadius: '6px', borderLeft: '3px solid #8b5cf6' }}>
                                                    {numeroALetras(montoRealTransferencia ? getNumericAmount(montoRealTransferencia) : 0)}
                                                </div>
                                            </div>
                                        </div>

                                        <p style={{ fontSize: '0.8rem', color: '#64748b', textAlign: 'center', margin: '0 0 1.25rem' }}>
                                            ⚠️ Al confirmar, el turno se cerrará formalmente y se imprimirá el ticket de arqueo.
                                        </p>

                                        <div className={styles.modalActions}>
                                            <button className="btn btn-secondary" onClick={() => setIsConfirmingClose(false)} disabled={isLoading}>
                                                ✏️ Modificar Cifras
                                            </button>
                                            <button className="btn btn-primary" onClick={handleClose} disabled={isLoading}>
                                                {isLoading ? 'Cerrando...' : 'Sí, Confirmar y Cerrar'}
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        <div className={styles.modalHeader}>
                                            <h3>Confirmar Cierre de Caja</h3>
                                            <p>Revisión final de valores antes de cerrar el turno.</p>
                                        </div>
                                        
                                        <div className={styles.balanceInfo}>
                                            <div className={styles.balanceRow}>
                                                <span><FontAwesomeIcon icon={faCashRegister} style={{marginRight: '8px'}} /> Fondo Inicial:</span>
                                                <span className={user?.role === 'cajero' || user?.role === 'gerente' ? styles.blurredAmount : ''}>${activeSession.monto_inicial.toFixed(2)}</span>
                                            </div>
                                            <div className={styles.balanceRow}>
                                                <span><FontAwesomeIcon icon={faMoneyBillWave} style={{marginRight: '8px'}} /> Ventas Efectivo:</span>
                                                <span className={user?.role === 'cajero' || user?.role === 'gerente' ? styles.blurredAmount : ''}>+${summary.efectivo.toFixed(2)}</span>
                                            </div>
                                            <div className={styles.balanceRow}>
                                                <span><FontAwesomeIcon icon={faCreditCard} style={{marginRight: '8px'}} /> Ventas Tarjeta:</span>
                                                <span className={user?.role === 'cajero' || user?.role === 'gerente' ? styles.blurredAmount : ''}>+${summary.tarjeta.toFixed(2)}</span>
                                            </div>
                                            <div className={styles.balanceRow}>
                                                <span><FontAwesomeIcon icon={faMoneyBillWave} style={{marginRight: '8px'}} /> Transferencias:</span>
                                                <span className={user?.role === 'cajero' || user?.role === 'gerente' ? styles.blurredAmount : ''}>+${(summary.transferencia || 0).toFixed(2)}</span>
                                            </div>
                                            {totalEntradas > 0 && (
                                                <div className={styles.balanceRow} style={{ color: '#10b981' }}>
                                                    <span><FontAwesomeIcon icon={faMoneyBillWave} style={{marginRight: '8px'}} /> Entradas/Refuerzos:</span>
                                                    <span>+${totalEntradas.toFixed(2)}</span>
                                                </div>
                                            )}
                                            <div className={styles.balanceRow}>
                                                <span><FontAwesomeIcon icon={faMinusCircle} style={{marginRight: '8px'}} /> Gastos Registrados:</span>
                                                <span>-${totalSalidas.toFixed(2)}</span>
                                            </div>
                                            <hr style={{ margin: '1rem 0', border: 'none', borderTop: '1px solid var(--border-color)' }} />
                                            <div className={styles.balanceRow}>
                                                <span style={{ fontWeight: 800 }}>Esperado en Efectivo:</span>
                                                <strong style={{ fontSize: '1.8rem', color: 'var(--brand-600)' }} className={user?.role === 'cajero' || user?.role === 'gerente' ? styles.blurredAmount : ''}>
                                                    ${(activeSession.monto_inicial + summary.efectivo + totalEntradas - totalSalidas).toFixed(2)}
                                                </strong>
                                            </div>
                                        </div>

                                        <div className={styles.inputGrid}>
                                            <div className={styles.inputGroup}>
                                                <label>Dinero en Efectivo (Físico)</label>
                                                <div className={styles.inputWithIcon}>
                                                    <span>$</span>
                                                    <input 
                                                        type="text" 
                                                        autoFocus
                                                        value={montoRealEfectivo}
                                                        onChange={(e) => setMontoRealEfectivo(formatMoney(e.target.value))}
                                                        onFocus={(e) => e.target.select()}
                                                        placeholder="0.00"
                                                    />
                                                </div>
                                            </div>
                                            <div className={styles.inputGroup}>
                                                <label>Pago con Tarjeta (Vouchers)</label>
                                                <div className={styles.inputWithIcon}>
                                                    <span>$</span>
                                                    <input 
                                                        type="text" 
                                                        value={montoRealTarjeta}
                                                        onChange={(e) => setMontoRealTarjeta(formatMoney(e.target.value))}
                                                        onFocus={(e) => e.target.select()}
                                                        placeholder="0.00"
                                                    />
                                                </div>
                                            </div>
                                            <div className={styles.inputGroup}>
                                                <label>Transferencia (Verificadas)</label>
                                                <div className={styles.inputWithIcon}>
                                                    <span>$</span>
                                                    <input 
                                                        type="text" 
                                                        value={montoRealTransferencia}
                                                        onChange={(e) => setMontoRealTransferencia(formatMoney(e.target.value))}
                                                        onFocus={(e) => e.target.select()}
                                                        placeholder="0.00"
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        <div className={styles.modalActions}>
                                            <button className="btn btn-secondary" onClick={() => { setShowCloseModal(false); setIsConfirmingClose(false); }}>
                                                Cancelar
                                            </button>
                                            <button className="btn btn-primary" onClick={handleProceedToConfirmation}>
                                                Revisar y Finalizar Turno →
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    )}

                    {showExpenseModal && (
                        <div className={styles.modalOverlay} onClick={() => {
                            setShowExpenseModal(false);
                            setExpenseMonto('');
                            setExpenseDesc('');
                            setHasTicket(false);
                        }}>
                            <div className={styles.modalContent} onClick={e => e.stopPropagation()}>
                                <div className={styles.modalTabs}>
                                    <button 
                                        type="button"
                                        className={`${styles.modalTab} ${movementType === 'egreso' ? styles.activeTabEgreso : ''}`}
                                        onClick={() => setMovementType('egreso')}
                                    >
                                        Salida (Gasto)
                                    </button>
                                    <button 
                                        type="button"
                                        className={`${styles.modalTab} ${movementType === 'ingreso' ? styles.activeTabIngreso : ''}`}
                                        onClick={() => setMovementType('ingreso')}
                                    >
                                        Entrada (Refuerzo)
                                    </button>
                                </div>

                                <div className={styles.modalHeader}>
                                    <h3>{movementType === 'ingreso' ? 'Registrar Entrada de Efectivo' : 'Registrar Salida de Efectivo'}</h3>
                                    <p>
                                        {movementType === 'ingreso' 
                                            ? 'Este monto se sumará automáticamente al efectivo esperado al cierre.' 
                                            : 'Este monto se descontará automáticamente del efectivo esperado al cierre.'}
                                    </p>
                                </div>
                                
                                <div className={styles.inputGroup}>
                                    <label>{movementType === 'ingreso' ? 'Concepto del Ingreso' : 'Concepto del Gasto'}</label>
                                    <input 
                                        type="text"
                                        placeholder={movementType === 'ingreso' ? 'Ej: Refuerzo de caja, fondo extra...' : 'Ej: Compra de insumos, pago de servicios...'}
                                        value={expenseDesc}
                                        onChange={(e) => setExpenseDesc(e.target.value)}
                                        autoFocus
                                    />
                                </div>

                                <div className={styles.inputGroup}>
                                    <label>{movementType === 'ingreso' ? 'Monto a ingresar a caja' : 'Monto a retirar de caja'}</label>
                                    <div className={styles.inputWithIcon}>
                                        <span>$</span>
                                        <input 
                                            type="text" 
                                            value={expenseMonto}
                                            onChange={(e) => setExpenseMonto(formatMoney(e.target.value))}
                                            onFocus={(e) => e.target.select()}
                                            placeholder="0.00"
                                        />
                                    </div>
                                </div>

                                <div style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '12px', padding: '1rem', background: '#f8fafc', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                                    <input 
                                        type="checkbox" 
                                        id="hasTicket"
                                        checked={hasTicket}
                                        onChange={(e) => setHasTicket(e.target.checked)}
                                        style={{ width: '20px', height: '20px', cursor: 'pointer' }}
                                    />
                                    <label htmlFor="hasTicket" style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--text-primary)', userSelect: 'none' }}>
                                        ¿Cuenta con comprobante / ticket físico?
                                    </label>
                                </div>

                                <div className={styles.modalActions}>
                                    <button className="btn btn-secondary" onClick={() => {
                                        setShowExpenseModal(false);
                                        setExpenseMonto('');
                                        setExpenseDesc('');
                                        setHasTicket(false);
                                    }}>
                                        Cancelar
                                    </button>
                                    <button 
                                        className={movementType === 'ingreso' ? 'btn btn-primary' : 'btn btn-danger'} 
                                        style={movementType === 'ingreso' ? { background: '#10b981', borderColor: '#10b981', color: 'white' } : undefined}
                                        onClick={handleRecordExpense} 
                                        disabled={isSavingExpense}
                                    >
                                        {isSavingExpense ? 'Guardando...' : movementType === 'ingreso' ? 'Confirmar Entrada' : 'Confirmar Salida'}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                    <p className={styles.helpText}><FontAwesomeIcon icon={faExclamationTriangle} /> Asegúrese de contar el efectivo físico antes de cerrar.</p>
                </section>

                <section className={styles.expensesCard}>
                    <div className={styles.cardHeader}>
                        <h3><FontAwesomeIcon icon={faCartArrowDown} /> Movimientos de Caja</h3>
                    </div>
                    <div className={styles.expensesList}>
                        {expenses.length > 0 ? expenses.map(exp => {
                            const isIncome = exp.monto < 0;
                            return (
                                <div key={exp.id} className={`${styles.expenseItem} ${isIncome ? styles.incomeItem : ''}`}>
                                    <div className={styles.expenseData}>
                                        <span className={styles.expenseDesc}>
                                            {exp.tiene_comprobante && <FontAwesomeIcon icon={faReceipt} style={{ color: '#10b981', marginRight: '6px' }} title="Con Comprobante" />}
                                            {exp.descripcion}
                                        </span>
                                        <small>{formatTime12H(exp.fecha || exp.id)}</small>
                                    </div>
                                    {isIncome ? (
                                        <strong className={styles.incomeAmount}>+${Math.abs(exp.monto).toFixed(2)}</strong>
                                    ) : (
                                        <strong className={styles.expenseAmount}>-${exp.monto.toFixed(2)}</strong>
                                    )}
                                </div>
                            );
                        }) : (
                            <p className={styles.emptyText}>No hay movimientos registrados.</p>
                        )}
                    </div>
                    {showTicketsModal && (
                        <div className={styles.modalOverlay} onClick={() => setShowTicketsModal(false)}>
                            <div className={styles.modalContent} style={{ maxWidth: '800px', width: '90%' }} onClick={e => e.stopPropagation()}>
                                <div className={styles.modalHeader} style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid #e2e8f0', paddingBottom: '1rem', marginBottom: '1rem' }}>
                                    <div style={{ flex: 1 }}>
                                        <h3 style={{ margin: '0 0 0.25rem 0', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.5rem', color: '#0f172a' }}>
                                            <FontAwesomeIcon icon={faTicketAlt} style={{ color: '#3b82f6' }} /> Tickets del Turno
                                        </h3>
                                        <p style={{ margin: 0, color: '#64748b', fontSize: '0.95rem' }}>Historial de ventas y operaciones de la jornada actual.</p>
                                    </div>
                                    <button onClick={() => setShowTicketsModal(false)} style={{ background: '#f1f5f9', border: 'none', cursor: 'pointer', fontSize: '1.2rem', color: '#64748b', width: '36px', height: '36px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all 0.2s' }} aria-label="Cerrar">
                                        <FontAwesomeIcon icon={faTimes} />
                                    </button>
                                </div>
                                <div style={{ maxHeight: '60vh', overflowY: 'auto', padding: '1rem 0' }}>
                                    
                                    <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.25rem' }}>
                                        {[
                                            { id: 'todos', label: 'Todos los Tickets' },
                                            { id: 'accesos', label: 'Accesos (Pekes)' },
                                            { id: 'pos', label: 'Tienda POS' },
                                            { id: 'cancelados', label: 'Cancelados / Nulos' }
                                        ].map(tab => (
                                            <button
                                                key={tab.id}
                                                onClick={() => setActiveTab(tab.id as any)}
                                                style={{
                                                    background: 'none',
                                                    border: 'none',
                                                    padding: '0.5rem 1rem',
                                                    cursor: 'pointer',
                                                    fontWeight: activeTab === tab.id ? 800 : 600,
                                                    color: activeTab === tab.id ? '#0f172a' : '#64748b',
                                                    borderBottom: activeTab === tab.id ? '2px solid #3b82f6' : '2px solid transparent',
                                                    transition: 'all 0.2s',
                                                    fontSize: '0.9rem'
                                                }}
                                            >
                                                {tab.label}
                                            </button>
                                        ))}
                                    </div>

                                    <table className={styles.ticketsTable}>
                                        <thead>
                                            <tr>
                                                <th>Folio</th>
                                                <th>Hora</th>
                                                <th>Cliente</th>
                                                <th>Total</th>
                                                <th>Estado</th>
                                                <th style={{ textAlign: 'right' }}>Acción</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {shiftTransactions.filter(tx => {
                                                if (activeTab === 'todos') return true;
                                                if (activeTab === 'cancelados') return tx.estado === 'cancelado';
                                                
                                                const hasSesiones = tx.sesiones && tx.sesiones.length > 0;
                                                const isCancelado = tx.estado === 'cancelado';
                                                
                                                if (activeTab === 'accesos') return hasSesiones && !isCancelado;
                                                if (activeTab === 'pos') return !hasSesiones && !isCancelado;
                                                return true;
                                            }).length === 0 ? (
                                                <tr><td colSpan={6} style={{ textAlign: 'center', padding: '3rem', color: '#64748b', fontStyle: 'italic' }}>No hay ventas registradas en esta categoría para el turno.</td></tr>
                                            ) : shiftTransactions.filter(tx => {
                                                if (activeTab === 'todos') return true;
                                                if (activeTab === 'cancelados') return tx.estado === 'cancelado';
                                                const hasSesiones = tx.sesiones && tx.sesiones.length > 0;
                                                const isCancelado = tx.estado === 'cancelado';
                                                if (activeTab === 'accesos') return hasSesiones && !isCancelado;
                                                if (activeTab === 'pos') return !hasSesiones && !isCancelado;
                                                return true;
                                            }).map(tx => (
                                                <tr key={tx.id} style={{ opacity: tx.estado === 'cancelado' ? 0.6 : 1 }}>
                                                    <td>
                                                        <span className={styles.folioCell}>{tx.id.substring(0,8).toUpperCase()}</span>
                                                    </td>
                                                    <td>{formatTime12H(tx.fecha)}</td>
                                                    <td>
                                                        {tx.clientes?.nombre ? (
                                                            tx.clientes.nombre
                                                        ) : (
                                                            <span className={styles.badgePOS}>Venta POS</span>
                                                        )}
                                                    </td>
                                                    <td>
                                                        <span className={styles.totalCell}>${tx.total}</span>
                                                        <span className={styles.methodSub}>{tx.metodo_pago}</span>
                                                    </td>
                                                    <td>
                                                        <span className={tx.estado === 'pagado' ? styles.badgeOpen : ''} style={{ background: tx.estado === 'cancelado' ? '#fef2f2' : undefined, color: tx.estado === 'cancelado' ? '#ef4444' : undefined, padding: '0.3rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800, marginTop: 0 }}>
                                                            {tx.estado.toUpperCase()}
                                                        </span>
                                                    </td>
                                                    <td>
                                                        <div className={styles.actionCell}>
                                                            <button 
                                                                onClick={() => handleViewTicket(tx)}
                                                                className={styles.btnAction}
                                                                title="Reimprimir o Ver Ticket"
                                                            >
                                                                <FontAwesomeIcon icon={faEye} />
                                                            </button>
                                                            {tx.estado !== 'cancelado' && (
                                                                <button 
                                                                    onClick={() => handleRequestCancel(tx)}
                                                                    className={`${styles.btnAction} ${styles.btnActionDanger}`}
                                                                    title="Anular Transacción o Ventas"
                                                                >
                                                                    <FontAwesomeIcon icon={faBan} />
                                                                </button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}

                </section>

                <AuthPinModal 
                    isOpen={showAuthModal}
                    onClose={() => setShowAuthModal(false)}
                    actionLabel={authActionPayload?.type === 'cancel_ticket' ? 'Autorizar anulación de ticket' : 'Autorizar salida de efectivo de caja'}
                    onAuthorized={(user) => {
                        setAuthorizer(user);
                        setShowAuthModal(false);
                        if (authActionPayload?.type === 'expense') {
                             setShowExpenseModal(true);
                        } else if (authActionPayload?.type === 'cancel_ticket') {
                             executeCancelTicket(authActionPayload.data.id, user.email);
                        }
                    }}
                />

                {/* Modal de motivo de cancelación de ticket */}
                {showCancelReasonModal && (
                    <div className={styles.modalOverlay} onClick={() => setShowCancelReasonModal(false)}>
                        <div className={styles.modalContent} onClick={e => e.stopPropagation()}>
                            <div className={styles.modalHeader}>
                                <h3><FontAwesomeIcon icon={faBan} style={{ color: '#ef4444', marginRight: '0.75rem' }} />Anular Ticket</h3>
                                <p>Esta acción es irreversible. Ingrese el motivo de la cancelación para continuar.</p>
                            </div>

                            <div className={styles.inputGroup}>
                                <label>Motivo de la cancelación</label>
                                <div className={styles.inputWithIcon}>
                                    <input
                                        type="text"
                                        autoFocus
                                        placeholder="Ej: Error en cobro, cliente solicitó reembolso..."
                                        value={cancelReasonText}
                                        onChange={e => setCancelReasonText(e.target.value)}
                                        onKeyDown={e => { if (e.key === 'Enter') confirmCancelTicket(); }}
                                    />
                                </div>
                            </div>

                            <div className={styles.modalActions}>
                                <button className="btn btn-secondary" onClick={() => setShowCancelReasonModal(false)}>
                                    Cancelar
                                </button>
                                <button
                                    className="btn btn-danger"
                                    onClick={confirmCancelTicket}
                                    disabled={!cancelReasonText.trim() || isLoading}
                                    style={{ background: '#ef4444', color: 'white', opacity: !cancelReasonText.trim() ? 0.5 : 1 }}
                                >
                                    {isLoading ? 'Anulando...' : 'Confirmar Anulación'}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
