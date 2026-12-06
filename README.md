# LUMVIK LEADS

A dark, premium lead-management workspace built with Next.js, TypeScript and Supabase.

## Current build
- Responsive dashboard with KPI cards, lead pipeline and lead-source overview
- Lead table with status filters and search
- Add-lead modal and CSV export
- Supabase multi-tenant schema with workspace membership and row-level security policies

The current dashboard uses local demo data in the browser. It is a UI/MVP foundation, **not yet connected to live authentication or persistent Supabase data**.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Supabase setup
1. Create a Supabase project.
2. Run `supabase/schema.sql` in the SQL Editor.
3. Copy `.env.example` to `.env.local` and add the project URL and anon key.
4. Authentication, workspace provisioning and database-backed CRUD are the next integration milestone.

Never expose a service-role key in browser code.

## Deploy to Vercel
Import this private GitHub repository in Vercel, select Next.js, and deploy. Add the Supabase environment variables after the backend integration is completed.
