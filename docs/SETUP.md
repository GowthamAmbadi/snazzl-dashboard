# Setting up Snazzl

These are the things you set up yourself. Secrets go into `.env.local` (never committed) or into
the Supabase and Vercel dashboards. They never go in the code.

Allow about 30 minutes.

## 1. Google Cloud: sign-in credentials

1. Open https://console.cloud.google.com and create a project called **Snazzl**.
2. Go to **APIs & Services → OAuth consent screen**.
   - User type: **Internal**. Because you use Google Workspace, only your company's accounts can
     use it.
   - App name: Snazzl. Support email: your email.
   - Scopes: leave the defaults (email, profile, openid). Calendar scopes come in Phase 2.
3. Go to **APIs & Services → Credentials → Create credentials → OAuth client ID**.
   - Application type: **Web application**.
   - Authorised JavaScript origins: `http://localhost:3000`, plus your live URL later (for example
     `https://snazzl.vercel.app`).
   - Authorised redirect URIs: `https://<your-project-ref>.supabase.co/auth/v1/callback`. You get
     the project ref in step 2.1.
4. Copy the **Client ID** and **Client secret**. You need them in step 2.3.

## 2. Supabase: database and sign-in

1. Go to https://supabase.com and create a **New project**.
   - Region: **Mumbai (ap-south-1)**.
   - Keep the database password somewhere safe.
2. In **Project Settings → API Keys**, copy the **Project URL**, the **publishable key** and the
   **secret key**.
3. In **Authentication → Sign In / Providers**:
   - Turn **Google** on and paste the Client ID and secret from step 1.4.
   - Turn **Email** sign-ups off, so that only Google sign-in works.
4. In **Authentication → URL Configuration**:
   - Site URL: `http://localhost:3000`. Change it to your live URL after step 4.
   - Redirect URLs: add `http://localhost:3000/auth/callback`. Add
     `https://<your-live-domain>/auth/callback` later.
5. Create the database tables and rules. In a terminal in this folder, run:
   ```
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npm run db:push
   ```
   If you don't want to use the command line, open **SQL Editor**, paste the contents of
   `supabase/migrations/20261208000100_phase1_core.sql`, and click **Run**.
6. In **Authentication → Hooks**, add a **Before User Created** hook:
   - Type: Postgres function.
   - Function: `public.hook_before_user_created`.

   This hook is what makes sign-in invite-only and limited to your domain.
7. In **Database → Extensions**, check that **pg_cron** is enabled. It sends the daily overdue
   reminders at 09:00 IST. If you enabled it only now, run `npm run db:push` again.

## 3. Run it on your computer

1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env.local` and fill it in:
   - `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, from step 2.2.
   - `SUPABASE_SECRET_KEY`, also from step 2.2. Scripts use it only; the browser never sees it.
   - `NEXT_PUBLIC_COMPANY_DOMAIN`, for example `snazzl.in`.
3. Run `npm install`.
4. Make yourself the first Super Admin:
   ```
   npm run bootstrap -- --email you@snazzl.in
   ```
5. Run `npm run dev`, open http://localhost:3000 and sign in with Google.

   The setup wizard opens and walks you through four steps:
   1. Company domain.
   2. Departments.
   3. Inviting people.
   4. Opening budgets. This step is a placeholder until Phase 3.

Invited people sign in with Google at the app's URL. No invitation email is sent.

## 4. Hosting on Vercel

1. Push the repository to GitHub and import it at https://vercel.com/new.
2. Add these environment variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `NEXT_PUBLIC_SITE_URL`, set to your live URL.
   - `NEXT_PUBLIC_COMPANY_DOMAIN`
   - `SUPABASE_SECRET_KEY`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. These are used on the
     server only, for meetings. Never give them a `NEXT_PUBLIC_` name.
3. Deploy. Then add the live URL in two places:
   - Supabase **Redirect URLs**: `https://<live>/auth/callback`, and set it as the Site URL.
   - Google Cloud **Authorised JavaScript origins**.

## 5. Google Calendar for meetings (Phase 2)

The Super Admin and department heads connect their own Google Calendar once, from the
**Meetings** page. Snazzl creates the event with a Google Meet link and Google emails the
invitations. Calendar keys are stored encrypted in the database. The encryption key is created
inside Supabase Vault by the Phase 2 migration, so there is no key for you to make.

1. In Google Cloud (project **Snazzl**), go to **APIs & Services → Library**, search for
   **Google Calendar API**, and click **Enable**.
2. Open **Google Auth Platform → Data Access → Add or remove scopes** and add
   `.../auth/calendar.events`. Click **Update**, then **Save**. Because the app is Internal,
   Google doesn't need to review it.
3. Open **Google Auth Platform → Clients → Snazzl web**. Under **Authorised redirect URIs**, add:
   - `http://localhost:3000/api/google/callback`
   - later, `https://<your-live-domain>/api/google/callback`

   Then click **Save**.
4. In `.env.local`, set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (the same OAuth client as
   sign-in), and check that `SUPABASE_SECRET_KEY` is set. The server now uses it to store and
   read calendar keys.
5. Restart `npm run dev`, open **Meetings**, and click **Connect Google Calendar**. Use the same
   Google account you sign in to Snazzl with.

## Demo data (never in production)

`npm run seed:demo` fills an empty database with sample people, projects and tasks. It does the
following:
- It refuses any database that is not local, unless you pass `--target-is-not-production`. Use
  that only for a separate test project.
- It creates demo users with the password `demo-password-123`.

To sign in as those users, set `NEXT_PUBLIC_ENABLE_DEV_LOGIN=true` and turn the Supabase Email
provider on, both in the test project only.

## Tests

`npm run test:e2e` runs the full browser check against your Supabase project. Before running it:
- Turn the Email provider on, and turn it off again afterwards.
- Start the app with `NEXT_PUBLIC_ENABLE_DEV_LOGIN=true`.

It creates temporary test-…@ accounts and deletes everything they made when it finishes.

`npm test` runs the permission tests. They apply the real migrations to an in-process Postgres
(PGlite) and check, role by role, what each person can and cannot read or change. Docker is not
needed.
