-- ══════════════════════════════════════════════════════════════
-- MIGRACIÓN 22: Columnas de Transferencias en Arqueos de Caja
-- Ejecutar en Supabase SQL Editor
-- ══════════════════════════════════════════════════════════════

ALTER TABLE public.arqueos_caja
  ADD COLUMN IF NOT EXISTS monto_final_transferencia_esperado NUMERIC(10,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS monto_final_transferencia_real NUMERIC(10,2) DEFAULT 0;

-- ══════════════════════════════════════════════════════════════
-- VERIFICACIÓN
-- ══════════════════════════════════════════════════════════════
-- SELECT id, monto_final_efectivo_esperado, monto_final_tarjeta_esperado, monto_final_transferencia_esperado, monto_final_transferencia_real FROM public.arqueos_caja ORDER BY fecha_apertura DESC LIMIT 5;
