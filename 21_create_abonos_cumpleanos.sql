-- ══════════════════════════════════════════════════════════════
-- MIGRACIÓN 21: Historial de Abonos en Cumpleaños
-- Ejecutar en Supabase SQL Editor
-- ══════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.abonos_cumpleanos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cumpleanos_id UUID NOT NULL REFERENCES public.eventos_cumpleanos(id) ON DELETE CASCADE,
    monto NUMERIC(10,2) NOT NULL CHECK (monto > 0),
    metodo_pago TEXT NOT NULL CHECK (metodo_pago IN ('efectivo', 'tarjeta', 'transferencia')),
    notas TEXT,
    arqueo_id UUID REFERENCES public.arqueos_caja(id) ON DELETE SET NULL,
    transaccion_id UUID REFERENCES public.transacciones(id) ON DELETE SET NULL,
    registrado_por TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Índices para consultas rápidas por evento y por corte de caja
CREATE INDEX IF NOT EXISTS idx_abonos_cumpleanos_evento
    ON public.abonos_cumpleanos (cumpleanos_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_abonos_cumpleanos_arqueo
    ON public.abonos_cumpleanos (arqueo_id);

-- Seguridad: habilitar Row Level Security (RLS)
ALTER TABLE public.abonos_cumpleanos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Auth All Abonos Cumpleanos" ON public.abonos_cumpleanos;

CREATE POLICY "Auth All Abonos Cumpleanos" ON public.abonos_cumpleanos
    FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ══════════════════════════════════════════════════════════════
-- VERIFICACIÓN
-- ══════════════════════════════════════════════════════════════
-- SELECT id, cumpleanos_id, monto, metodo_pago, arqueo_id, transaccion_id, created_at FROM public.abonos_cumpleanos LIMIT 5;
