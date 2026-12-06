# LUMVIK LEADS

A multi-tenant lead management workspace built with Next.js 15, TypeScript, React and Supabase.

## Current product
- Email/password authentication and workspace provisioning
- Seven-stage sales pipeline with mouse, touch and iPad-friendly movement
- Lead profiles, editable details, internal notes and activity history
- Follow-up tasks with due dates, completion and overdue indicators
- Workspace invitations and member directory
- Dashboard metrics, stage breakdown and CSV export
- Free, copy-ready follow-up message templates (no AI API required)\n- Gmail OAuth connection, recent-message API and Gmail draft creation API\n- WhatsApp Business Cloud API connection, outbound messages and signed inbound webhook

## Phase 2 / provider integrations
The product keeps paid AI disabled. The AI endpoint and UI have been removed so an OpenAI key or API credit is not required.

Gmail and WhatsApp Business require external provider setup before they can be activated:
- Gmail: Google Cloud OAuth app, authorized redirect URI, consent configuration and least-privilege Gmail scopes.
- WhatsApp: Meta Business account, WhatsApp Business Platform phone number, access token, webhook verification and approved message templates where required.
- Public website forms: a verified domain and anti-spam protection (for example, Cloudflare Turnstile) should be configured before accepting anonymous submissions.

Do not paste provider secrets into client-side code or commit them to GitHub. Use Vercel environment variables and server-side routes only. These integrations are not represented as connected until provider credentials and callback/webhook setup are completed.

## Database
1. Create a Supabase project.
2. Run `supabase/schema.sql`.
3. Run `supabase/phase1_migration.sql`.
4. Run `supabase/phase2_phase3_security.sql` in the Supabase SQL Editor to harden workspace roles and policies.
5. Configure Supabase Auth email settings as appropriate for your deployment.

The security migration is a separate step and must be run in Supabase; pushing it to GitHub does not execute it automatically.

## Environment
Copy `.env.example` to `.env.local` and set:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Never expose a Supabase service-role key in browser code. Never commit `.env.local`.

## Run locally
Run `npm install` followed by `npm run dev`.

## Deploy
Import the repository into Vercel and configure the Supabase public environment variables. Redeploy after changing environment variables or database migrations.