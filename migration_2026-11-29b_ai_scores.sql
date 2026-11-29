-- Migration 2026-11-29 (b): keep every AI model's score with each report (applied in Supabase).
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS ai_scores JSONB;
COMMENT ON COLUMN public.reports.ai_scores IS 'Raw AI output: {"reason":..,"scores":{"pothole":..,"garbage":..},"models":{model_id: score}}';
