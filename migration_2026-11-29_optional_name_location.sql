-- =============================================================================
-- Migration 2026-11-29
--  * The citizen app no longer asks for a name  -> reporter_name is optional.
--  * A report may arrive WITHOUT coordinates (phone could not get a location).
--    Such reports must carry a landmark in location_name and go to admin review.
-- Safe to run more than once.
-- =============================================================================
ALTER TABLE public.reports ALTER COLUMN reporter_name DROP NOT NULL;
ALTER TABLE public.reports ALTER COLUMN latitude      DROP NOT NULL;
ALTER TABLE public.reports ALTER COLUMN longitude     DROP NOT NULL;

DROP POLICY IF EXISTS "Public can submit reports" ON public.reports;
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
