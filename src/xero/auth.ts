import type { TokenStore, XeroTokens } from "../store/tokens.js";

const AUTHORIZE_URL = "https://login.xero.com/identity/connect/authorize";
const TOKEN_URL = "https://identity.xero.com/connect/token";
const CONNECTIONS_URL = "https://api.xero.com/connections";

/**
 * Read-only granular scopes. Apps created on or after 2 March 2026 must use
 * granular scopes; the old broad ones (accounting.transactions,
 * accounting.reports.read) are refused for new apps.
 */
export function scopes(): string {
  const base = [
    "offline_access", // refresh tokens, so the weekly run works unattended
    "accounting.settings.read", // organisation, chart of accounts
    "accounting.invoices.read", // bills and sales invoices
    "accounting.reports.trialbalance.read",
    "accounting.reports.profitandloss.read",
    "accounting.reports.banksummary.read",
  ];
  if (process.env.XERO_PAYROLL !== "false") base.push("payroll.payruns.read", "payroll.employees.read");
  return base.join(" ");
}

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
  return v;
}

export const redirectUri = () => process.env.XERO_REDIRECT_URI ?? "http://localhost:5000/callback";

export function consentUrl(state: string): string {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: env("XERO_CLIENT_ID"),
    redirect_uri: redirectUri(),
    scope: scopes(),
    state,
  });
  return `${AUTHORIZE_URL}?${q}`;
}

async function tokenRequest(body: Record<string, string>): Promise<XeroTokens> {
  const basic = Buffer.from(`${env("XERO_CLIENT_ID")}:${env("XERO_CLIENT_SECRET")}`).toString("base64");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  if (!res.ok) throw new Error(`Xero token request failed: ${res.status} ${await res.text()}`);
  const t = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number; scope: string };
  return {
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: Date.now() + t.expires_in * 1000,
    scope: t.scope,
  };
}

export function exchangeCode(code: string): Promise<XeroTokens> {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri() });
}

/** Returns a valid access token, refreshing (and saving the rotated refresh token) when needed. */
export async function accessToken(store: TokenStore): Promise<string> {
  const tokens = await store.load();
  if (!tokens) throw new Error("Not connected to Xero yet. Run `npm run connect` first.");
  if (tokens.expires_at - Date.now() > 120_000) return tokens.access_token;

  const fresh = await tokenRequest({ grant_type: "refresh_token", refresh_token: tokens.refresh_token });
  await store.save(fresh); // save before anything else can fail: the old refresh token is now dead
  return fresh.access_token;
}

export interface Connection {
  tenantId: string;
  tenantName: string;
  tenantType: string;
}

/** Every Xero organisation this login was given access to. */
export async function connections(token: string): Promise<Connection[]> {
  const res = await fetch(CONNECTIONS_URL, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Xero connections failed: ${res.status} ${await res.text()}`);
  const all = (await res.json()) as Connection[];
  return all.filter((c) => c.tenantType === "ORGANISATION");
}
