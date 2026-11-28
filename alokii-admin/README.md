# Tidy City Admin

Separate admin website (login + dashboard). It is deployed as its own Vercel project with
**Root Directory = `alokii-admin`** and is not linked from the public citizen site.
Admins sign in with Supabase Auth; only emails in `public.admin_users` can read or change data.
