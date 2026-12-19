# Sangam HRMS: GitHub Pages and Supabase

## Current application state (updated 2026-12-14, branch cloud-sync-integration)

The app now signs in with Supabase and saves to the cloud. `js/core/cloud.js` adds: email/password sign-in (single HR admin),
save-through to `hrms_records` (every local change is queued in the same IndexedDB transaction, then pushed), reconciliation at
sign-in (records missing on one side are copied; otherwise the newer change wins; nothing is deleted), offline queueing, and a
status/sign-out bar. IndexedDB remains the fast local working copy, so the synchronous `HR.db` contract is unchanged.

**The one-time IndexedDB migration is automatic:** the first sign-in on the computer that holds the real data pushes every local
record to the cloud. Open the app on THAT computer/browser first. A second device then pulls everything.

`cloud_config.js` holds only the project URL and the publishable key. Keep it that way.

## 1. GitHub Pages

1. Open GitHub → SangamElectronics/HRMS → Settings → Pages.
2. Under Build and deployment, choose **GitHub Actions** as the source.
3. Use the workflow in `.github/workflows/pages.yml`. It deploys the repository root when code is pushed to `main`, or when manually run from Actions.
4. Merge the reviewed deployment workflow to `main`. Then check Actions for a successful Pages deployment.
5. GitHub shows the published URL in Settings → Pages and the workflow deployment environment.

The workflow serves the existing static app as-is. No build step is required.

## 2. Supabase schema

1. Open the Sangam HRMS Supabase project.
2. Open SQL Editor → New query.
3. Run `supabase/migrations/202612140001_initial_hrms_cloud.sql`.
4. Confirm `public.hrms_records` and `public.hrms_audit` exist and RLS is enabled.

The migration is intended to be re-runnable. If earlier manually-created tables have incompatible column definitions or duplicate owner/store/record keys, stop and inspect the table and existing rows before resolving any SQL error. Do not delete records to force it through.

The policies use `auth.uid()` rather than a hard-coded user UUID. They allow authenticated users to access only records owned by their own authenticated user ID. There is no anonymous access or delete policy.

## 3. Authentication URL configuration

After the site is published:

1. In Supabase → Authentication → URL Configuration, set Site URL to the exact GitHub Pages URL shown by GitHub.
2. Add the same URL to Redirect URLs.
3. Keep `http://localhost:3000` only if you use that local development address. Site URL must not contain a wildcard.

## 4. Key handling

- Use only the Supabase publishable key in browser code.
- Never commit a Supabase secret key or legacy `service_role` key into HTML, JavaScript, GitHub Actions or a public repository.
- A publishable key is not a security boundary: RLS must remain enabled and correct.
- Do not put employee personal data, salary, bank details or attendance records in Git commits, test fixtures or public issues.

## 5. Remaining checks before real data

Automated: `python3 tests/cloud_test.py` (24 checks against a mocked Supabase) and `node tests/e2e.js` (local mode).
Done on the live project: RLS write/upsert, other-owner insert denied, delete denied, anonymous read denied, audit mirror.
Still to do by the HR admin: first sign-in on the computer with the real data, compare record counts (Backup screen vs Supabase
Table Editor), open each module once, and sign in from a second browser.
