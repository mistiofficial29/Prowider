# Start here — Windows setup and submission

**Important:** this is a real full-stack Next.js + PostgreSQL application, not a static HTML site. Do not open source files by double-clicking. The database must be running before the app can save enquiries. No real payment or email service is needed.

## 1. Extract and open

1. Extract the complete ZIP (do not run commands while viewing the compressed archive).
2. Open the extracted `prowider` folder in VS Code. Confirm that `package.json` is in the folder you opened.
3. Open Terminal → New Terminal (PowerShell). Install [Node.js LTS](https://nodejs.org/en/download) if necessary. Node must be 22.12 or newer; version 24 LTS is recommended.
4. Run:

```powershell
node -v
npm -v
npm ci
```

If PowerShell prevents `npm.ps1` from running, choose the **Command Prompt** terminal in VS Code or use `npm.cmd` instead of `npm`. Do not weaken system-wide execution policy.

## 2. Choose a real PostgreSQL database

### Option A — Supabase (recommended for submission)

1. Sign in to <https://supabase.com/dashboard> and create a project on the free plan if available. Choose a strong database password and keep it private.
2. Wait until it is ready, then select **Connect**. Copy the **transaction pooler** connection string (usually port 6543) and the **session pooler** connection string (usually port 5432). Replace the password placeholder; percent-encode special characters in the password.
3. Run the setup wizard:

```powershell
npm run setup:env
```

Paste the transaction connection for DATABASE_URL, then the session connection for DIRECT_URL. Leave TEST_DATABASE_URL empty unless you have a separate, disposable test database. The wizard generates random webhook/session secrets and a unique evaluator password and writes them to private `.env`.

If the database provider uses a private CA, download the root certificate from database settings and add its PEM contents to `.env` as DATABASE_CA_CERT (literal `\n` between lines). Never disable certificate verification. Consult [Supabase connection documentation](https://supabase.com/docs/guides/database/connecting-to-postgres) and [TLS certificate instructions](https://supabase.com/docs/guides/database/psql). The exact provider UI may change.

### Option B — Local PostgreSQL (no cloud account required for local running)

1. Install PostgreSQL for Windows: <https://www.postgresql.org/download/windows/>.
2. Start PostgreSQL and open pgAdmin. Connect using your installer password. Create databases named `prowider` and `prowider_test` (right click Databases → Create → Database).
3. Run `npm run setup:env`. Example input for a typical installation:

```text
DATABASE_URL = postgresql://postgres:YOUR_PASSWORD@localhost:5432/prowider
DIRECT_URL   = [press Enter to reuse DATABASE_URL]
TEST_DATABASE_URL = postgresql://postgres:YOUR_PASSWORD@localhost:5432/prowider_test
```

Replace YOUR_PASSWORD with your actual URL-encoded PostgreSQL password; do not paste the labels or brackets into the prompts. The test database is optional, but integration and E2E testing require it. **Tests wipe the test database. Never point them at application data.**

## 3. Initialize the database and run

```powershell
npm run db:migrate
npm run db:seed
npm run dev
```

When the terminal reports Ready, open <http://localhost:3000>. Keep the terminal running.

- Customer enquiry: <http://localhost:3000/request-service> (public)
- Common provider dashboard: <http://localhost:3000/dashboard> (evaluator login)
- Testing panel: <http://localhost:3000/test-tools> (same login)

Open `.env` in VS Code. Copy the value beside TEST_TOOLS_PASSWORD (without surrounding quotation marks) into the sign-in form. Do not share the .env file; share only the evaluator password over a private recruiter message.

For a simple demo, open dashboard and request-service in two browser tabs. Submit synthetic details for Service 1. Confirm Providers 1, 2 and 3 receive the first lead and their remaining quotas update from 10 to 9 without refreshing. The next Service 1 lead rotates the optional providers. If quota is exhausted, the lead is recorded as pending.

## 4. Verify locally

Run these commands in a terminal from the project directory. Stop the development server before running the production E2E suite.

```powershell
npm run lint
npm run format:check
npm run typecheck
npm run test:unit
npm run test:integration
npx playwright install chromium
npm run build
npm run test:e2e
```

Unit tests do not use a database. Integration and E2E tests use TEST_DATABASE_URL and **erase its data**. If you chose Supabase and did not set up an isolated PostgreSQL test database, skip only those two commands until you have done so. To run the production build locally: `npm start`.

## 5. Publish the repository (GitHub Desktop)

A GitHub Actions workflow is included to rerun checks on pushes and pull requests. Review its results after publishing.

The included Git history reflects the actual import and edits performed on the uploaded project; it does not invent commits from development before this review.

1. Install and sign in to [GitHub Desktop](https://desktop.github.com/).
2. File → Add local repository → select the extracted `prowider` folder (not its parent).
3. Review the changes. Never commit `.env`, generated clients, node_modules or build artifacts. These are ignored by .gitignore.
4. Click **Publish repository** and choose a repository name (e.g. prowider-assignment). Make it public only if recruiter guidelines allow this; otherwise grant the reviewer access.
5. Copy the real GitHub repository URL.

Official guide: <https://docs.github.com/en/desktop/adding-and-cloning-repositories/adding-an-existing-project-to-github-using-github-desktop?platform=windows>.

## 6. Deploy to Vercel

Use a **remote** PostgreSQL instance (Option A). A database at localhost on your computer is not reachable by Vercel. Run the migration and seed against that remote instance once before deployment.

1. Sign in to <https://vercel.com/> using GitHub.
2. Add New → Project → import the published repository. Framework: Next.js; root directory: project root.
3. Add the following environment variables from your private .env: DATABASE_URL, SESSION_SECRET, PAYMENT_WEBHOOK_SECRET, TEST_TOOLS_PASSWORD, SUBSCRIPTION_PRICE_MINOR, SUBSCRIPTION_CURRENCY, NOTIFICATION_MODE and DATABASE_CA_CERT if needed. Do not add TEST_DATABASE_URL, and do not upload .env.
4. For the first deployment omit APP_URL (the app can use Vercel's production hostname). Click Deploy.
5. After you have the real HTTPS URL, set APP_URL to that exact production origin, e.g. `https://your-chosen-app.vercel.app` (no path), then redeploy. Do not substitute the example URL in your submission.
6. Open the URL in an incognito window. Verify the public page loads; dashboard and test tools require the evaluator password; login works; enquiry shows up in dashboard; invalid webhook test is rejected; payment and notification recovery work; sign out removes access. Run integrity checks. Make sure the published site itself is accessible to the evaluator (Vercel deployment protection must not inadvertently block the app's own API calls).

Official guide: <https://vercel.com/docs/git>.

## 7. Send the recruiter

- Actual live demo URL
- Actual GitHub repository URL
- Private evaluator password (not database password, SESSION_SECRET or PAYMENT_WEBHOOK_SECRET)
- Mention that subscription and notification delivery are simulations, as permitted by the assignment.
- README and technical docs are in the repository.

Do not say deployed or tested on Vercel until you have verified those actual URLs.

## Common errors

| Problem                        | Fix                                                                                                      |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- |
| npm not recognized             | Install Node.js LTS, restart VS Code.                                                                    |
| package.json not found         | Open the extracted prowider folder itself.                                                               |
| P1001 / cannot reach database  | Verify database is running and the URL/password are correct; for cloud use the correct pooler addresses. |
| Invalid env configuration      | .env must exist with all named secrets and URLs. Run setup wizard once, then edit manually.              |
| Certificate verification error | Configure the real database server's CA PEM; do not use insecure TLS.                                    |
| Database tables missing        | Run db:migrate and db:seed.                                                                              |
| Port 3000 in use               | Stop the other app, or change both APP_URL and port when starting Next.js.                               |
| Login says invalid password    | Use TEST_TOOLS_PASSWORD from your own .env, not a placeholder from a screenshot.                         |
| E2E database name error        | Create a separate disposable DB whose name contains test; never reuse the demo DB.                       |
