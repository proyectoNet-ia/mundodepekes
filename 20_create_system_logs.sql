-- ══════════════════════════════════════════════════════════════
-- MIGRACIÓN 20: Módulo de LOG y Salud del Sistema
-- Registro centralizado de errores, fallos de red y diagnóstico por PC
-- ══════════════════════════════════════════════════════════════

-- 1. CREAR TABLA DE LOGS DEL SISTEMA
CREATE TABLE IF NOT EXISTS public.system_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    device_id TEXT NOT NULL,
    device_label TEXT NOT NULL DEFAULT 'Sin etiqueta',
    user_id UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
    user_email TEXT,
    user_role TEXT,
    severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARN', 'ERROR', 'CRITICAL')),
    category TEXT NOT NULL CHECK (category IN ('RUNTIME', 'NETWORK', 'SUPABASE', 'SYNC', 'PRINTER', 'HEALTH')),
    module TEXT NOT NULL DEFAULT 'App',
    message TEXT NOT NULL,
    stack TEXT,
    context JSONB NOT NULL DEFAULT '{}'::jsonb,
    env JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- 2. HABILITAR ROW LEVEL SECURITY (RLS) INMEDIATAMENTE
ALTER TABLE public.system_logs ENABLE ROW LEVEL SECURITY;

-- 3. ÍNDICES DE CONSULTA RÁPIDA (Orden cronológico, PC y severidad)
CREATE INDEX IF NOT EXISTS idx_system_logs_created_at
    ON public.system_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_system_logs_device_created
    ON public.system_logs (device_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_system_logs_severity_created
    ON public.system_logs (severity, created_at DESC);

-- 4. POLÍTICAS RLS
-- Cualquier usuario autenticado (cajero/gerente/admin) puede reportar errores o chequeos de salud
DROP POLICY IF EXISTS "Auth Insert System Logs" ON public.system_logs;
CREATE POLICY "Auth Insert System Logs"
ON public.system_logs
FOR INSERT
TO authenticated
WITH CHECK (true);

-- Solo administradores pueden consultar los logs del sistema
DROP POLICY IF EXISTS "Admin Select System Logs" ON public.system_logs;
CREATE POLICY "Admin Select System Logs"
ON public.system_logs
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.perfiles
        WHERE public.perfiles.id = auth.uid()
        AND public.perfiles.rol_slug = 'admin'
    )
    OR auth.email() = 'admin@mundodepekes.com'
);

-- Solo administradores pueden purgar logs antiguos
DROP POLICY IF EXISTS "Admin Delete System Logs" ON public.system_logs;
CREATE POLICY "Admin Delete System Logs"
ON public.system_logs
FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.perfiles
        WHERE public.perfiles.id = auth.uid()
        AND public.perfiles.rol_slug = 'admin'
    )
    OR auth.email() = 'admin@mundodepekes.com'
);

-- 5. HABILITAR REALTIME PARA MONITOREO EN VIVO
ALTER TABLE public.system_logs REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
        AND tablename = 'system_logs'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.system_logs;
    END IF;
END $$;
