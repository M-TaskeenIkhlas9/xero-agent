import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import Anthropic from "@anthropic-ai/sdk";
import { aiReview, MODEL } from "./ai/review.js";
import { CHECKS, runChecks } from "./checks/index.js";
import { config } from "./config.js";
import { toDay } from "./dates.js";
import { demoClients } from "./demo/fixtures.js";
import { sendReportEmail } from "./report/email.js";
import { renderReport } from "./report/html.js";
import { tokenStoreFromEnv } from "./store/tokens.js";
import type { CheckKey, ClientData, ClientReport } from "./types.js";
import { accessToken, connections } from "./xero/auth.js";
import { fetchClientData, XeroClient } from "./xero/api.js";

// Usage: tsx src/run.ts [--demo] [--no-ai] [--no-email] [--as-of=YYYY-MM-DD] [--only=name]
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];

const asOf = opt("as-of") ?? toDay(new Date());
const demo = flag("demo");
const useAi = !flag("no-ai") && Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const sendEmail = !flag("no-email");

async function loadClients(): Promise<ClientData[]> {
  if (demo) return demoClients(asOf);

  const store = tokenStoreFromEnv();
  const exclude = (process.env.XERO_EXCLUDE ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const only = opt("only")?.toLowerCase();
  let token = await accessToken(store);
  const orgs = (await connections(token)).filter(
    (o) => !exclude.includes(o.tenantName.toLowerCase()) && (!only || o.tenantName.toLowerCase().includes(only)),
  );
  console.log(`Checking ${orgs.length} Xero organisations as of ${asOf}`);

  const out: ClientData[] = [];
  for (const org of orgs) {
    token = await accessToken(store); // refreshes if a long run outlives the 30-minute token
    try {
      out.push(await fetchClientData(new XeroClient(token, org.tenantId), org.tenantId, org.tenantName, asOf));
    } catch (e) {
      // Whole-client failure: show every check as "couldn't read", never as clean.
      const msg = e instanceof Error ? e.message : String(e);
      const fetchErrors = Object.fromEntries(CHECKS.map((c) => [c.key, msg])) as Record<CheckKey, string>;
      out.push({ tenantId: org.tenantId, name: org.tenantName, asOf, bankAccounts: [], suspenseAccounts: [], bills: [], receivables: [], payroll: null, pnl: null, fetchErrors });
    }
  }
  return out;
}

async function main() {
  const clients = await loadClients();
  const reports: ClientReport[] = clients.map((d) => ({ tenantId: d.tenantId, name: d.name, results: runChecks(d, config) }));

  if (useAi) {
    const anthropic = new Anthropic();
    for (const r of reports) {
      try {
        const ok = await aiReview(anthropic, r);
        if (!ok) console.warn(`AI review declined for ${r.name}; rule-based results kept.`);
      } catch (e) {
        console.warn(`AI review failed for ${r.name}: ${e instanceof Error ? e.message : e}`);
      }
    }
  } else if (!flag("no-ai")) {
    console.warn("No ANTHROPIC_API_KEY set: running without the AI review.");
  }

  const html = renderReport(reports, { asOf, aiModel: useAi ? MODEL : null });
  await mkdir("reports", { recursive: true });
  const file = `reports/${asOf}${demo ? "-demo" : ""}.html`;
  await writeFile(file, html);
  await writeFile(file.replace(/\.html$/, ".json"), JSON.stringify(reports, null, 2));

  for (const r of reports) {
    const marks = r.results.map((x) => ({ fix: "R", check: "A", clean: ".", na: "-" })[x.status]).join(" ");
    console.log(`${marks}  ${r.name}`);
  }
  console.log(`(R = fix this week, A = worth a check, . = clean, - = not in use)\nReport: ${file}`);

  if (sendEmail) {
    const fixes = reports.filter((r) => r.results.some((x) => x.status === "fix")).length;
    await sendReportEmail(html, `Xero watch ${asOf}: ${fixes} of ${reports.length} clients need fixing`);
    console.log("Email sent.");
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
