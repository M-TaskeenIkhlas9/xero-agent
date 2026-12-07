# Xero Watch

Every Monday, this checks every client's Xero file for 7 kinds of problem and emails one report:

| # | Check | What it looks for | Uses AI? |
|---|---|---|---|
| 1 | Bank feeds | Bank accounts that were active but have had no reconciled activity for 7+ days | No |
| 2 | Suspense | Any balance left on a suspense account | No |
| 3 | Duplicates | Same supplier, same amount within 10 days, or the same supplier reference twice | No |
| 4 | VAT | Bill lines whose VAT looks wrong for the cost or the supplier | Yes: Claude judges each one |
| 5 | Debtors | Customers 60+ days overdue | No |
| 6 | Payroll | Draft pay runs past their date; PAYE liability that doesn't match the pay runs | No |
| 7 | Odd costs | Expense lines that jumped to 2× their 3-month average | Yes: Claude explains each jump |

It only **reads** from Xero. It never changes anything in a client's books.

## Try it now (no accounts needed)

```bash
npm install
npm run demo      # 12 made-up clients, writes reports/<date>-demo.html
npm test
```

Open the HTML file in a browser to see the report.

## Set it up for real (about 30 minutes)

### 1. Create the Xero app (free)
1. Go to developer.xero.com, then **My Apps**, then **New app**.
2. Choose **Web app**. Set the redirect URI to `http://localhost:5000/callback`.
3. Copy the Client ID and create a Client Secret.

The app starts on Xero's free **Starter** tier (up to 5 organisations). For 6 to 50 clients, upgrade the app to **Core** (AUD 35/month) in the Xero developer portal.

### 2. Fill in `.env`
```bash
cp .env.example .env
```
Add `XERO_CLIENT_ID`, `XERO_CLIENT_SECRET` and `ANTHROPIC_API_KEY` (from console.anthropic.com; a $5 top-up lasts months).

### 3. Connect your clients (once)
```bash
npm run connect
```
Open the link, log in with the Xero user that has access to your clients, and **tick every client organisation**. Tokens are saved to `data/tokens.json`.

To try Xero's free Demo Company first, tick only that.

### 4. Check the setup, then do a first real run
```bash
npm run doctor                 # checks Xero, Claude, Supabase, email and GitHub; says what to fix
npm run weekly -- --no-email
```
Open `reports/<date>.html`. Run alongside your manual checks for a week or two and tune the thresholds in `src/config.ts`.

### 5. Run it every Monday automatically (free)
1. **Supabase** (free): create a project and run `supabase/schema.sql` in the SQL editor. Add `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` to `.env`. The key must be the **secret** key (`sb_secret_…`, or the legacy `service_role` key), not the publishable/anon one: Project Settings, then API Keys. Run `npm run connect` again so the tokens are saved there.
2. **Resend** (free): verify your sending domain, create an API key, and set `RESEND_API_KEY`, `REPORT_FROM` and `REPORT_TO`.
3. Push this folder to a **private** GitHub repo (a public one would let anyone download the weekly client reports). Then copy your `.env` into the repo's Actions settings in one go:
   ```bash
   npm run github-secrets
   ```
   That sets the secrets (`XERO_CLIENT_ID`, `XERO_CLIENT_SECRET`, `ANTHROPIC_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `RESEND_API_KEY`) and the variables (`REPORT_FROM`, `REPORT_TO`, and `CLAUDE_MODEL`, `XERO_EXCLUDE`, `XERO_PAYROLL` if set). It copies nothing until every required value is filled in. To do it by hand instead: Settings, then Secrets and variables, then Actions.
4. Run `npm run doctor` once more: every line should be ✔. Then under Actions, open **Weekly Xero watch** and click **Run workflow** once to test it. After that it runs every Monday at 06:00 UTC. Only one run happens at a time, so a manual run can't clash with the Monday one.

## Commands

| Command | What it does |
|---|---|
| `npm run demo` | Report from made-up data, no Xero or AI needed |
| `npm run connect` | Log in to Xero and choose client organisations |
| `npm run doctor` | Check every part of the setup and say what to fix |
| `npm run github-secrets` | Copy `.env` into the GitHub repo's Actions secrets and variables |
| `npm run weekly` | Real run: check all clients, AI review, email the report |
| `npm run weekly -- --no-email --no-ai` | Rules only, no email |
| `npm run weekly -- --only=bakery` | Only clients whose name contains "bakery" |
| `npm run weekly -- --as-of=2026-11-30` | Check as at another date |
| `npm test` | Run the tests |

## Monthly cost (12 clients, weekly)

| Item | Cost |
|---|---|
| Xero API, Core tier (6 to 50 organisations) | AUD 35 (free for 5 or fewer) |
| Claude: Opus 5.5 (default) / Haiku 5.5 | about $4 / about $0.10 |
| GitHub Actions, Supabase, Resend | $0 (free tiers) |

Set `CLAUDE_MODEL=claude-haiku-5-5` for the cheapest AI. Opus judges VAT more carefully.

## Things to know

- **Bank feeds:** Xero has no public "feed last refreshed" signal, so this check uses reconciled activity from the Bank Summary report. A red flag means the feed is broken *or* reconciliation is behind. Both need a look.
- **Payroll:** compares the PAYE/NI liability account with the tax on pay runs HMRC hasn't been paid for yet. Employment Allowance, CIS and student loan deductions can cause small differences, so gaps under 10% are "worth a check", not "fix". UK Payroll only.
- **VAT:** written for UK VAT codes (`INPUT2` and others). Code flags suspicious lines and Claude decides. Claude can be wrong, so always check before changing a return.
- **If data can't be read:** a check whose data couldn't be read from Xero shows as "worth a check" with the reason. It is never shown as clean.
- **Xero login:** expires if unused for 60 days. The weekly run keeps it alive. If a run fails with a token error, run `npm run connect` again.
- **Client data:** the AI only receives the flagged items (supplier, account, amounts), not whole ledgers. Make sure your engagement letters cover using an AI processor. Under Xero's developer terms, API data must not be used to train AI models; this app doesn't do that.
- **Thresholds:** all in `src/config.ts`.

## Layout

```
src/
  run.ts             weekly entry point
  connect.ts         one-time Xero login
  doctor.ts          setup checker
  github-secrets.ts  copies .env to GitHub Actions
  setup.ts           rules both of those share
  config.ts          all thresholds
  xero/auth.ts       OAuth, granular read-only scopes
  xero/api.ts        Xero API calls, turned into one ClientData per client
  checks/*.ts        the 7 checks (pure functions, unit-tested)
  ai/review.ts       Claude: VAT verdicts, cost explanations, summary
  report/html.ts     the email report
  report/email.ts    sending via Resend
  demo/fixtures.ts   12 fictional clients
```
