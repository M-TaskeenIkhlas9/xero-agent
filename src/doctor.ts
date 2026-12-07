import "dotenv/config";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { MODEL } from "./ai/review.js";
import { emailDomain, GITHUB_SECRETS, GITHUB_VARS, isUnset, REQUIRED_FOR_ACTIONS, supabaseKeyProblem } from "./setup.js";
import { supabaseHeaders, SupabaseTokenStore, tokenStoreFromEnv } from "./store/tokens.js";
import { accessToken, connections, scopes } from "./xero/auth.js";

// `npm run doctor`: checks every piece of the setup and says what to fix.
// Read-only apart from one thing: if the Xero login is due for renewal it is
// renewed and saved, exactly as the weekly run would do.

type Status = "ok" | "warn" | "fail" | "skip";
interface Line {
  name: string;
  status: Status;
  detail: string;
}

const env = process.env;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function checkXero(): Promise<Line[]> {
  if (isUnset(env.XERO_CLIENT_ID) || isUnset(env.XERO_CLIENT_SECRET)) {
    return [{ name: "Xero app", status: "fail", detail: "XERO_CLIENT_ID / XERO_CLIENT_SECRET are empty. Create the app at developer.xero.com (README step 1)." }];
  }
  const store = tokenStoreFromEnv();
  const where = store instanceof SupabaseTokenStore ? "Supabase" : "data/tokens.json";
  const out: Line[] = [{ name: "Xero app", status: "ok", detail: "Client ID and secret are set." }];

  let token: string;
  try {
    token = await accessToken(store);
  } catch (e) {
    out.push({ name: "Xero login", status: "fail", detail: `${msg(e)} (looked in ${where})` });
    return out;
  }

  const saved = await store.load();
  const have = new Set(saved?.scope.split(" ") ?? []);
  const lacking = scopes().split(" ").filter((s) => !have.has(s));
  if (lacking.length) {
    out.push({ name: "Xero permissions", status: "warn", detail: `Login is missing ${lacking.join(", ")}. Run npm run connect again.` });
  }

  try {
    const orgs = await connections(token);
    if (orgs.length === 0) {
      out.push({ name: "Xero login", status: "fail", detail: "Logged in, but no organisations were ticked. Run npm run connect and tick your clients." });
      return out;
    }
    const names = orgs.map((o) => o.tenantName);
    const shown = names.slice(0, 6).join(", ") + (names.length > 6 ? `, and ${names.length - 6} more` : "");
    out.push({ name: "Xero login", status: "ok", detail: `${orgs.length} organisations: ${shown}. Login kept in ${where}.` });
    if (orgs.length > 5) {
      out.push({ name: "Xero tier", status: "warn", detail: `${orgs.length} organisations: the free Starter tier allows 5. Make sure the app is on Core (developer.xero.com).` });
    }

    const lower = names.map((n) => n.toLowerCase());
    const unknown = (env.XERO_EXCLUDE ?? "").split(",").map((s) => s.trim()).filter((s) => s && !lower.includes(s.toLowerCase()));
    if (unknown.length) {
      out.push({ name: "XERO_EXCLUDE", status: "warn", detail: `No organisation is called ${unknown.map((u) => `"${u}"`).join(", ")}. Names must match exactly.` });
    }
  } catch (e) {
    out.push({ name: "Xero login", status: "fail", detail: msg(e) });
  }
  return out;
}

async function checkClaude(): Promise<Line> {
  if (isUnset(env.ANTHROPIC_API_KEY) && isUnset(env.ANTHROPIC_AUTH_TOKEN)) {
    return { name: "Claude", status: "warn", detail: "No ANTHROPIC_API_KEY: reports will have no AI verdicts on VAT or cost jumps." };
  }
  try {
    await new Anthropic().models.retrieve(MODEL); // free: no tokens used
    return { name: "Claude", status: "ok", detail: `Key works; ${MODEL} is available.` };
  } catch (e) {
    return { name: "Claude", status: "fail", detail: `${MODEL}: ${msg(e)}` };
  }
}

async function checkSupabase(): Promise<Line> {
  const url = env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = env.SUPABASE_SERVICE_KEY?.trim();
  if (!url && !key) {
    return { name: "Supabase", status: "warn", detail: "Not set: fine on this computer, but the weekly GitHub run needs it (README step 5)." };
  }
  if (!url || !key) return { name: "Supabase", status: "fail", detail: "Set both SUPABASE_URL and SUPABASE_SERVICE_KEY, or neither." };
  const problem = supabaseKeyProblem(key);
  if (problem) return { name: "Supabase", status: "fail", detail: problem };

  try {
    const res = await fetch(`${url}/rest/v1/xero_tokens?select=id,updated_at`, { headers: supabaseHeaders(key) });
    const body = await res.text();
    if (res.status === 404 || body.includes("PGRST205") || body.includes("42P01")) {
      return { name: "Supabase", status: "fail", detail: "Table xero_tokens is missing. Run supabase/schema.sql in the Supabase SQL editor." };
    }
    if (!res.ok) return { name: "Supabase", status: "fail", detail: `${res.status} ${body.slice(0, 200)}` };
    const [row] = JSON.parse(body) as { updated_at: string }[];
    if (!row) {
      return { name: "Supabase", status: "warn", detail: "Connected, but no Xero login saved yet. Run npm run connect with SUPABASE_* in .env." };
    }
    return { name: "Supabase", status: "ok", detail: `Xero login saved, last renewed ${row.updated_at.slice(0, 16).replace("T", " ")} UTC.` };
  } catch (e) {
    return { name: "Supabase", status: "fail", detail: `Can't reach ${url}: ${msg(e)}` };
  }
}

async function checkEmail(): Promise<Line> {
  if (isUnset(env.RESEND_API_KEY)) {
    return { name: "Email", status: "warn", detail: "No RESEND_API_KEY: run with --no-email, or set it up (README step 5)." };
  }
  if (isUnset(env.REPORT_FROM) || isUnset(env.REPORT_TO)) {
    return { name: "Email", status: "fail", detail: "REPORT_FROM and REPORT_TO are empty or still the sample addresses." };
  }
  const domain = emailDomain(env.REPORT_FROM!);
  if (!domain) return { name: "Email", status: "fail", detail: `REPORT_FROM "${env.REPORT_FROM}" has no email address in it.` };
  if (domain === "resend.dev") {
    return { name: "Email", status: "warn", detail: "Sending from resend.dev only reaches your own Resend login email. Verify your domain to send to anyone." };
  }

  try {
    const res = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${env.RESEND_API_KEY}` } });
    const body = await res.text();
    if (res.status === 401 && body.includes("restricted")) {
      return { name: "Email", status: "warn", detail: `Key is send-only, so the domain can't be checked. Make sure ${domain} shows "Verified" in Resend.` };
    }
    if (!res.ok) return { name: "Email", status: "fail", detail: `Resend: ${res.status} ${body.slice(0, 200)}` };
    const found = (JSON.parse(body) as { data: { name: string; status: string }[] }).data.find((d) => d.name.toLowerCase() === domain);
    if (!found) return { name: "Email", status: "fail", detail: `${domain} isn't added in Resend. Add it under Domains and set the DNS records.` };
    if (found.status !== "verified") {
      return { name: "Email", status: "fail", detail: `${domain} is "${found.status}" in Resend. Finish the DNS records until it says Verified.` };
    }
    return { name: "Email", status: "ok", detail: `Sends from ${domain} (verified) to ${env.REPORT_TO}.` };
  } catch (e) {
    return { name: "Email", status: "fail", detail: `Can't reach Resend: ${msg(e)}` };
  }
}

function checkGithub(): Line[] {
  const gh = (...args: string[]) => spawnSync("gh", args, { encoding: "utf8" });
  const view = gh("repo", "view", "--json", "nameWithOwner,visibility");
  if (view.error || view.status !== 0) {
    return [{ name: "GitHub", status: "skip", detail: "gh isn't installed or this folder isn't a GitHub repo." }];
  }
  const repo = JSON.parse(view.stdout) as { nameWithOwner: string; visibility: string };
  const out: Line[] = [
    repo.visibility === "PUBLIC"
      ? { name: "GitHub repo", status: "fail", detail: `${repo.nameWithOwner} is public: anyone could download the weekly client reports. Settings > Change visibility > Private.` }
      : { name: "GitHub repo", status: "ok", detail: `${repo.nameWithOwner} is private.` },
  ];

  const names = (kind: "secret" | "variable") => {
    const r = gh(kind, "list", "--json", "name");
    return r.status === 0 ? new Set((JSON.parse(r.stdout) as { name: string }[]).map((x) => x.name)) : null;
  };
  const secrets = names("secret");
  const vars = names("variable");
  if (!secrets || !vars) {
    out.push({ name: "GitHub settings", status: "skip", detail: "Couldn't list the repo's secrets (need admin access)." });
    return out;
  }

  const isSecret = (k: string) => (GITHUB_SECRETS as readonly string[]).includes(k);
  const missing: string[] = REQUIRED_FOR_ACTIONS.filter((k) => !(isSecret(k) ? secrets : vars).has(k));
  if (!secrets.has("ANTHROPIC_API_KEY")) missing.push("ANTHROPIC_API_KEY (optional)");
  const wrongPlace = GITHUB_VARS.filter((k) => secrets.has(k));
  if (wrongPlace.length) {
    out.push({ name: "GitHub settings", status: "warn", detail: `${wrongPlace.join(", ")} are secrets, but the workflow reads them as variables.` });
  }
  out.push(
    missing.length
      ? { name: "GitHub settings", status: "warn", detail: `Not set on GitHub: ${missing.join(", ")}. Run npm run github-secrets.` }
      : { name: "GitHub settings", status: "ok", detail: "All secrets and variables the weekly run needs are set." },
  );
  return out;
}

async function main() {
  if (!existsSync(".env")) console.log("No .env file: copy .env.example to .env and fill it in.\n");

  const [xero, claude, supabase, email] = await Promise.all([checkXero(), checkClaude(), checkSupabase(), checkEmail()]);
  const lines = [...xero, claude, supabase, email, ...checkGithub()];

  const mark: Record<Status, string> = { ok: "✔", warn: "!", fail: "✘", skip: "-" };
  const width = Math.max(...lines.map((l) => l.name.length));
  for (const l of lines) console.log(`${mark[l.status]}  ${l.name.padEnd(width)}  ${l.detail}`);

  const fails = lines.filter((l) => l.status === "fail").length;
  const warns = lines.filter((l) => l.status === "warn").length;
  console.log(
    fails
      ? `\n${fails} thing(s) to fix (✘).`
      : warns
        ? `\nWorks, with ${warns} thing(s) worth a look (!).`
        : "\nAll set. Try: npm run weekly -- --no-email",
  );
  process.exit(fails ? 1 : 0);
}

main().catch((e) => {
  console.error(msg(e));
  process.exit(1);
});
