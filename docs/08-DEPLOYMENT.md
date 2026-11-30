# 08 — Deployment

## Recommendation
- **App:** Vercel (Nuxt/Nitro zero-config SSR, env var management, preview deploys, git-push deploys). Cloudflare/Netlify are viable alternatives; Vercel chosen for minimal ops.
- **Backend:** Supabase hosted project (prod) + local Supabase stack (dev). Migrations applied with `supabase db push` from CI or manually after review.
- **Scheduler:** Supabase **pg_cron + pg_net** → `POST https://<app>/api/cron/reminders` every 15 minutes (hourly until FB-006) with header `x-cron-secret`. Reason: Vercel Hobby cron is limited to once per day (±1 hour precision), which can't deliver reminders at each user's chosen hour; Vercel Pro cron or an external scheduler also work. Notes from docs: pg_net requests are fire-and-forget without retry (hourly cadence + idempotent log makes this fine); `cron.job_run_details` needs periodic cleanup (add a small cleanup job).

## Production (FOUNDATION-014, 2026-11-28)
| | |
|---|---|
| App | https://house-management-puce.vercel.app (Vercel Hobby, Git integration: every push to `main` deploys; PRs get preview deploys) |
| Functions region | `fra1`, set in `nuxt.config.ts` (`nitro.vercel.functions.regions`) to sit next to the database |
| Supabase | project `house-management`, ref `tblaawpxvpttnwhskmbm`, region `eu-central-1` (Frankfurt), Free plan, Postgres 17 |
| Vercel env vars | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (publishable), `NUXT_GIFT_CARD_SECRET_KEY` (Production, set 2026-11-28 for Phase 4; read at runtime, never in the build; backed up in a password manager). `SUPABASE_SECRET_KEY` is **not** set: no server code uses it yet; add it when the first server route needs it (Phase 5 cron) |

Project creation choices: Data API on, "Grant API access to new tables automatically" on (same as local/CI; every migration revokes and grants explicitly), "Enable RLS on new tables automatically" on (safety net; migrations enable RLS explicitly).

**Applying migrations (manual, not in CI).** CI only applies migrations to a throwaway local stack. Production is migrated by hand, before merging/deploying code that needs the change (keep migrations backward-compatible). Once per machine: `npx supabase login` and `npx supabase link --project-ref tblaawpxvpttnwhskmbm`. Then:
```bash
npx supabase db push --remote --dry-run   # lists the migrations that would be applied
npx supabase db push --remote
npx supabase migration list --remote      # local and remote columns match
```
Note: CLI v3 targets the **local** stack unless `--remote` is passed. Read-only checks: `npx supabase db query --remote --read-only "<sql>"`.

## Free-tier notes (D12)
Checked against Supabase docs on 2026-11-28:
- **Pausing:** Free projects with low activity over a 7-day period are paused (paid plans never are). Normal use and, from Phase 5, the hourly reminder job keep it active. **To resume:** dashboard → the project → "Resume"/"Restore"; data and config come back as they were. Current docs allow restoring a paused project for up to a year (an older 2024 changelog said 90 days); after that only the backup file can be downloaded and restored into a new project.
- **Backups:** the Free plan has **no automatic backups** (daily backups start at Pro). Make an off-site dump regularly (e.g. monthly and before risky migrations), and keep it out of the repo:
  ```bash
  npx supabase db dump --remote -f prod-schema.sql
  npx supabase db dump --remote --data-only -f prod-data.sql
  ```
  Storage files (Phase 3; gift-card attachments from Phase 4) are not included in database dumps; back them up separately. Gift-card codes in a dump are ciphertext: restoring them needs `NUXT_GIFT_CARD_SECRET_KEY`.
- **Extensions:** `pg_cron` and `pg_net` are available on the project (verified with a read-only query; enabled in Phase 5). Realtime is included on the Free plan (quotas apply); used by the shopping list since Phase 2 (`shopping_items`, `shopping_sections` in the `supabase_realtime` publication).
- No emails are sent (email confirmation disabled), so no SMTP provider is needed; password resets are done manually (see "Auth settings").

## Auth settings (D11, FOUNDATION-015)
Local values live in `supabase/config.toml` `[auth]`. Production is set by hand in the dashboard (Authentication), not with `supabase config push`, because the URLs differ:
- **Sign In / Providers:** Email enabled; **"Confirm email" off** (no emails are sent, signup returns a session immediately). All other providers, phone, anonymous sign-ins and MFA off.
- **Minimum password length:** 6, matching `PASSWORD_MIN_LENGTH` in `shared/validation/auth.ts`.
- **URL Configuration:** Site URL = `https://house-management-puce.vercel.app`; redirect URLs = `https://house-management-puce.vercel.app/**`. No auth flow redirects today (no email links, no OAuth); these matter once magic links/OAuth are added.
- **"Allow new users to sign up": on, and stays on** (D11). Email addresses are unverified, so anyone with the URL can create an account, but without an invite code it has no household and RLS gives it no data. Accepted trade-off: strangers could create empty accounts that count toward free-tier quotas; if that happens, delete them under Authentication → Users and, if needed, turn this setting off (the signup page then shows "Sign-up is closed").

**Manual password reset** (no reset emails): in the dashboard SQL Editor, run
```sql
update auth.users
set encrypted_password = extensions.crypt('<new password>', extensions.gen_salt('bf')), updated_at = now()
where email = '<user email>';
```
then share the new password privately; the user can sign in with it immediately. The update does not revoke refresh tokens, so other devices may stay signed in. Verified against the local stack: the old password is rejected and the new one works. Don't paste the password into anything that is saved (tickets, chat history); use a temporary one if unsure.

## Environment variables
| Var | Scope |
|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (publishable/anon; named `SUPABASE_KEY` until 2026-11-29, which `@nuxtjs/supabase` still accepts) | public/runtime |
| `SUPABASE_SECRET_KEY` (service role; `@nuxtjs/supabase` v2 name, replaces deprecated `SUPABASE_SERVICE_KEY`) | server only |
| `NUXT_VAPID_PUBLIC_KEY` (public; served to the browser by `GET /api/push/public-key`), `NUXT_VAPID_PRIVATE_KEY`, `NUXT_VAPID_SUBJECT` | web push (Phase 5). Generate the pair with `npx web-push generate-vapid-keys`; subject = the app URL. Private key server only. Changing the pair invalidates every device subscription (users turn notifications on again) |
| `NUXT_CRON_SECRET` | server only (Phase 5); the same value is stored in Supabase Vault as `cron_secret` for the pg_net job |
| `NUXT_GIFT_CARD_SECRET_KEY` | server only (Phase 4, D27): 32 random bytes, base64 (`openssl rand -base64 32`). Same value in every environment that reads the same database; **back it up in a password manager** — without it stored gift-card codes cannot be decrypted. CI uses a throwaway test key |

## Pipeline
PR → CI (typecheck, lint, DB types check, vitest incl. RLS tests on local Supabase, build, Playwright smoke) → merge to `main` → Vercel production deploy. Migrations: reviewed in PR, applied to prod before/with deploy (backward-compatible changes preferred).

## Checklist (Phase 0) — done 2026-11-28
The offline shell (`/offline-shell`, PWA-007) is prerendered during the build, so `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` must be available to the **build** (Vercel's default for env vars) — as they already are for the public runtime config.

Create Supabase prod project; push migrations; apply the Auth settings above; create Vercel project; set env vars; deploy; confirm HTTPS (required for PWA/push). Verified: HTTPS with HSTS, `/` → `/login`, manifest and service worker served, functions run in `fra1`, live client bundle contains only the publishable key and project URL (no secret key), real signup auto-confirmed and household created, RLS enabled on every `public` table, production schema matches `types/database.types.ts`.

## Reminder job (Phase 5, NOTIF-008)
`supabase/migrations/*_reminders_cron.sql` enables `pg_cron` + `pg_net` and schedules the reminder job (`reminders-hourly`, `0 * * * *`; replaced by `reminders`, `*/15 * * * *`, in `*_task_due_time_hour_reminders.sql`, FB-006; calls `private.run_reminders()`) and `reminders-cleanup-daily` (03:30 UTC: `reminder_log` older than 180 days, cron history older than 14 days). `run_reminders()` reads two **Vault** secrets and does nothing until both exist, so the migration is safe to apply first.

Once per environment, in the dashboard **SQL Editor** (not saved anywhere else; replace the placeholders):
```sql
select vault.create_secret('https://house-management-puce.vercel.app/api/cron/reminders', 'reminders_url');
select vault.create_secret('<same value as NUXT_CRON_SECRET>', 'cron_secret');
```
To rotate: set the new `NUXT_CRON_SECRET` in Vercel, redeploy, then `select vault.update_secret((select id from vault.secrets where name = 'cron_secret'), '<new value>');`.
Check runs: `select status_code, content, created from net._http_response order by created desc limit 5;` (pg_net keeps responses ~6 hours) and `select * from cron.job_run_details order by start_time desc limit 5;`. A manual run: `select private.run_reminders();`.
Locally the job targets `http://host.docker.internal:3000/api/cron/reminders`; the Nuxt dev server listens on localhost only, so local runs fail to connect unless the server listens on all interfaces (verified the chain with a throwaway receiver instead; the route itself is tested directly).
