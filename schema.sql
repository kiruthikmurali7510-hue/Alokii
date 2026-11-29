-- =============================================================================
-- Alokii / Tidy City — database schema + Row Level Security
-- Safe to run more than once. Run storage_policies.sql afterwards.
-- =============================================================================

-- ---------- reports table (matches every column the apps read/write) ---------
CREATE TABLE IF NOT EXISTS public.reports (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    reporter_name         TEXT,                                -- optional (no longer collected)
    reporter_phone        TEXT NOT NULL,
    image_url             TEXT NOT NULL,
    description           TEXT,
    latitude              NUMERIC,                             -- NULL = phone could not get a location
    longitude             NUMERIC,
    location_name         TEXT,
    issue_type            TEXT NOT NULL,                       -- 'Pothole', 'Garbage Overflow', 'Streetlight Issue', 'Other'
    status                TEXT NOT NULL DEFAULT 'Pending',     -- 'Pending', 'In Progress', 'Resolved', 'REVIEW_NEEDED', 'Requires Review'
    ai_label              TEXT,
    ai_confidence         NUMERIC,
    priority_level        TEXT NOT NULL DEFAULT 'Medium Priority', -- 'Low Priority', 'Medium Priority', 'High Priority'
    priority_score        NUMERIC NOT NULL DEFAULT 0,
    repeated_count        INTEGER NOT NULL DEFAULT 1,
    unresolved_days       INTEGER NOT NULL DEFAULT 0,
    is_neglected          BOOLEAN NOT NULL DEFAULT false,
    admin_notes           TEXT,
    resolved_at           TIMESTAMPTZ,
    road_type             TEXT,
    ai_scores             JSONB,                               -- raw AI output: reason, scores, per-model scores                                -- 'Main Road', 'Medium Road', 'Local Road', 'Unknown'
    issue_severity_score  NUMERIC,
    road_importance_score NUMERIC,
    nearby_hospital_count INTEGER,
    nearby_police_count   INTEGER,
    nearby_shop_count     INTEGER,
    nearby_risk_score     NUMERIC
);

-- For databases created from the older schema: add any missing columns.
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS road_type             TEXT;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS issue_severity_score  NUMERIC;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS road_importance_score NUMERIC;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS nearby_hospital_count INTEGER;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS nearby_police_count   INTEGER;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS nearby_shop_count     INTEGER;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS nearby_risk_score     NUMERIC;

-- ---------- indexes ----------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_reports_status       ON public.reports(status);
CREATE INDEX IF NOT EXISTS idx_reports_issue_type   ON public.reports(issue_type);
CREATE INDEX IF NOT EXISTS idx_reports_created_at   ON public.reports(created_at);
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS ai_scores JSONB;
-- Relax columns on databases created before 2026-11-29
ALTER TABLE public.reports ALTER COLUMN reporter_name DROP NOT NULL;
ALTER TABLE public.reports ALTER COLUMN latitude      DROP NOT NULL;
ALTER TABLE public.reports ALTER COLUMN longitude     DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reports_lat_lng      ON public.reports(latitude, longitude);

-- ---------- updated_at trigger ----------------------------------------------
CREATE OR REPLACE FUNCTION public.update_modified_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_reports_modtime ON public.reports;
CREATE TRIGGER update_reports_modtime
    BEFORE UPDATE ON public.reports
    FOR EACH ROW
    EXECUTE FUNCTION public.update_modified_column();

-- ---------- who is an admin --------------------------------------------------
-- Only e-mails listed here are administrators, even if someone manages to
-- create a Supabase Auth account. Add admins with:
--   INSERT INTO public.admin_users(email) VALUES ('you@example.com');
CREATE TABLE IF NOT EXISTS public.admin_users (
    email TEXT PRIMARY KEY
);
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;  -- no policies = nobody can read it directly

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.admin_users
        WHERE lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    );
$$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

-- ---------- Row Level Security on reports -----------------------------------
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

-- Remove the old wide-open policies.
DROP POLICY IF EXISTS "Allow anonymous insert" ON public.reports;
DROP POLICY IF EXISTS "Allow anonymous select" ON public.reports;
DROP POLICY IF EXISTS "Allow anonymous update" ON public.reports;
DROP POLICY IF EXISTS "Public can submit reports" ON public.reports;
DROP POLICY IF EXISTS "Admins can read reports"   ON public.reports;
DROP POLICY IF EXISTS "Admins can update reports" ON public.reports;
DROP POLICY IF EXISTS "Admins can delete reports" ON public.reports;

-- Citizens (no login) may only SUBMIT a new, sane report. They cannot read,
-- change or delete anything, so reporter names/phones are never exposed.
CREATE POLICY "Public can submit reports" ON public.reports
    FOR INSERT TO anon, authenticated
    WITH CHECK (
        status IN ('Pending', 'REVIEW_NEEDED', 'Requires Review')
        AND (
              (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
           OR (latitude IS NULL AND longitude IS NULL
               AND status IN ('REVIEW_NEEDED', 'Requires Review')
               AND char_length(coalesce(location_name, '')) BETWEEN 1 AND 500)
        )
        AND (reporter_name IS NULL OR char_length(reporter_name) BETWEEN 1 AND 100)
        AND char_length(reporter_phone) BETWEEN 7 AND 20
        AND char_length(coalesce(description, '')) <= 2000
        AND resolved_at IS NULL
    );

CREATE POLICY "Admins can read reports"   ON public.reports FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY "Admins can update reports" ON public.reports FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins can delete reports" ON public.reports FOR DELETE TO authenticated USING (public.is_admin());
