# Sangam HRMS: GitHub Pages and Supabase

## Current application state

The existing app is a static HTML/JavaScript application. Its shared database wrapper (`js/core/db.js`) uses browser IndexedDB, database name `SangamHRMS`. The data layer (`js/core/data.js`) performs record and audit writes using IndexedDB transactions.

GitHub Pages hosts static files only. Supabase is the planned cloud database and authentication service.

**This branch currently contains only the cloud database schema foundation. It does not yet migrate IndexedDB records or switch the app to cloud storage.** Do not use it for production employee, attendance, payroll or bank data until the adapter, authentication flow, import/reconciliation and multi-device tests are complete.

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

## 5. Required engineering work before production

The IndexedDB wrapper exposes operations such as `getAll`, `getByIndex`, `put`, `add`, `clear` and `transact`. The transaction callback in `HR.db.transact` is synchronous and relies on IndexedDB request callbacks. Supabase/PostgREST is asynchronous and cannot be substituted with a few REST calls while preserving that contract.

Next implementation phases:

1. Add Supabase client configuration and a sign-in/sign-out/session restoration flow.
2. Design a cloud adapter for every declared HRMS store, or refactor the shared data layer and callers together.
3. Preserve atomic business-record-plus-audit writes using a database RPC/function or other transaction-safe server-side approach.
4. Add a one-time IndexedDB export/import process with counts, duplicate checks and reconciliation. Never silently overwrite cloud records.
5. Test employee CRUD, attendance upload/correction, leave, payroll approval, audit history, backup/restore, refresh and a second browser/device.
6. Verify RLS with the authorized account and an unauthenticated session.

Until these are complete, hosting the app on GitHub Pages does not make its data cloud-based; it remains in the local browser.
