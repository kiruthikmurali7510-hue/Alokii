-- =============================================================================
-- Storage rules for the 'report-images' bucket. Safe to run more than once.
-- Create the bucket first (Storage -> New bucket -> "report-images" -> Public).
-- =============================================================================

-- Limit what can be uploaded: images only, max 10 MB.
UPDATE storage.buckets
SET file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
WHERE id = 'report-images';

DROP POLICY IF EXISTS "Allow public upload to report-images"    ON storage.objects;
DROP POLICY IF EXISTS "Allow public read from report-images"    ON storage.objects;
DROP POLICY IF EXISTS "Allow public update of report-images"    ON storage.objects;
DROP POLICY IF EXISTS "Public can upload report images"         ON storage.objects;
DROP POLICY IF EXISTS "Admins can list report images"           ON storage.objects;
DROP POLICY IF EXISTS "Admins can delete report images"         ON storage.objects;

-- Anyone may upload a new image (citizens report without logging in)...
CREATE POLICY "Public can upload report images" ON storage.objects
    FOR INSERT TO anon, authenticated
    WITH CHECK (bucket_id = 'report-images');

-- ...but nobody can overwrite existing images, and only admins can list/delete.
-- (Images stay viewable by their direct public URL because the bucket is public;
--  removing the old public SELECT policy only stops people from listing every file.)
CREATE POLICY "Admins can list report images" ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'report-images' AND public.is_admin());

CREATE POLICY "Admins can delete report images" ON storage.objects
    FOR DELETE TO authenticated
    USING (bucket_id = 'report-images' AND public.is_admin());
