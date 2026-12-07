# LUMVIK LEADS

A multi-tenant lead management workspace built with Next.js 15, TypeScript, React and Supabase.

## Current product
- Email/password authentication and workspace provisioning
- Seven-stage sales pipeline with mouse, touch and iPad-friendly movement
- Lead profiles, editable details, internal notes and activity history
- Follow-up tasks with due dates, completion and overdue indicators
- Secure, single-use workspace invitation links with expiry, revocation, and in-app approval queue (no Vercel team access required)
- Protected company roles, confirmed role changes, Founder recovery and member directory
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
4. Run `supabase/phase2_phase3_security.sql`.
5. Run `supabase/company_hierarchy_migration.sql`.
6. Run `supabase/company_hierarchy_visibility_migration.sql`.
7. Run `supabase/department_lead_transfers_migration.sql`.
8. Run `supabase/display_names_migration.sql`.
9. Run `supabase/integrations_migration.sql`.
10. Run `supabase/optional_lead_website_migration.sql`.
11. Run `supabase/founder_roles_invitations_migration.sql` to hash invite tokens, protect role assignment, and install secure invitation RPCs and restricted Founder recovery.
12. Run `supabase/team_invitation_approval_migration.sql` after it. This changes invitation acceptance into a join request and grants workspace membership only after an authorised Team Center approval.
13. In Supabase → Authentication → URL Configuration, set the Site URL to the stable production URL and add that same production origin (for example `https://app.example.com/**`) to the Redirect URLs allow list. Invitation signup confirmation uses this redirect with the original `?invite=` token preserved. Configure email confirmation as appropriate for your deployment.

The security and Founder recovery migrations must be run in Supabase; pushing them to GitHub does not execute them automatically. After running the migration, sign in with the confirmed `madhujana2009@gmail.com` account to attempt recovery. Recovery changes only an existing membership in a workspace owned by that account; if no single match exists, it stops without creating or changing a workspace.

## Environment
Copy `.env.example` to `.env.local` and set:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_APP_URL` — the stable, public production URL used in team invitation links. Do not set this to a deployment-specific Vercel preview URL. Keep preview deployments protected; the production URL must be publicly reachable by invited teammates.

Never expose a Supabase service-role key in browser code. Never commit `.env.local`.

## Run locally
Run `npm install` followed by `npm run dev`.

## Deploy
Import the repository into Vercel and configure the Supabase public environment variables. Redeploy after changing environment variables or database migrations.