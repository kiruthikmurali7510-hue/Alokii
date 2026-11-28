// src/services/supabaseClient.js
// Pre-configured Supabase client for the web app.
// The URL and anon key are public by design; what protects the data is
// Row Level Security (see schema.sql) and admin sign-in via Supabase Auth.
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://ygngrswqcldyypqttjho.supabase.co';
const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inlnbmdyc3dxY2xkeXlwcXR0amhvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI0NTI0MzMsImV4cCI6MjA5ODAyODQzM30.UgffuSqpoP2GozL2nKyMLanCYqF0bJ-NnlVDF0Q4cAc';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
