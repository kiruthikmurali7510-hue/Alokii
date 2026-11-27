// supabase.js - shared Supabase client (React Native + web)
// The URL and anon key are public by design; the data is protected by Row Level
// Security (see schema.sql) and admin sign-in via Supabase Auth.
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL =
  process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://ygngrswqcldyypqttjho.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inlnbmdyc3dxY2xkeXlwcXR0amhvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI0NTI0MzMsImV4cCI6MjA5ODAyODQzM30.UgffuSqpoP2GozL2nKyMLanCYqF0bJ-NnlVDF0Q4cAc';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    // Keep the admin signed in between app launches on phones.
    storage: Platform.OS === 'web' ? undefined : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
