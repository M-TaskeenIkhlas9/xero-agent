// Small rules shared by `npm run doctor` and `npm run github-secrets`.

/** Values GitHub keeps hidden (Settings > Secrets and variables > Actions > Secrets). */
export const GITHUB_SECRETS = [
  "XERO_CLIENT_ID",
  "XERO_CLIENT_SECRET",
  "ANTHROPIC_API_KEY",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_KEY",
  "RESEND_API_KEY",
] as const;

/** Plain settings (same page, Variables tab). */
export const GITHUB_VARS = ["REPORT_FROM", "REPORT_TO", "CLAUDE_MODEL", "XERO_EXCLUDE", "XERO_PAYROLL"] as const;

/** The weekly GitHub run cannot work without these. ANTHROPIC_API_KEY is optional (rules-only report). */
export const REQUIRED_FOR_ACTIONS = [
  "XERO_CLIENT_ID",
  "XERO_CLIENT_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_KEY",
  "RESEND_API_KEY",
  "REPORT_FROM",
  "REPORT_TO",
] as const;

type Env = Record<string, string | undefined>;

const PLACEHOLDER = /yourpractice\.co\.uk|example\.(com|org)/i;

/** True for an empty value or one still holding the sample from .env.example. */
export function isUnset(value: string | undefined): boolean {
  const v = value?.trim() ?? "";
  return v === "" || PLACEHOLDER.test(v);
}

export function splitForGithub(env: Env) {
  const pick = (keys: readonly string[]) =>
    keys.filter((k) => !isUnset(env[k])).map((k) => [k, env[k]!.trim()] as [string, string]);
  return {
    secrets: pick(GITHUB_SECRETS),
    vars: pick(GITHUB_VARS),
    missing: REQUIRED_FOR_ACTIONS.filter((k) => isUnset(env[k])),
  };
}

/** "Xero Watch <watch@firm.co.uk>" or "watch@firm.co.uk" -> "firm.co.uk". */
export function emailDomain(from: string): string | null {
  const m = from.trim().match(/@([^@<>\s]+)>?$/);
  return m?.[1]?.toLowerCase() ?? null;
}

/**
 * The weekly run must write the rotated Xero token back, which only the secret
 * (service_role) key may do. Returns what is wrong with the key, or null.
 */
export function supabaseKeyProblem(key: string): string | null {
  const k = key.trim();
  if (k.startsWith("sb_publishable_")) {
    return "This is the publishable key. Use the secret key (Supabase > Project Settings > API Keys > Secret keys).";
  }
  if (k.startsWith("eyJ")) {
    try {
      const role = JSON.parse(Buffer.from(k.split(".")[1] ?? "", "base64url").toString("utf8")).role;
      if (role !== "service_role") {
        return `This key's role is "${role}". Use the service_role key (Supabase > Project Settings > API Keys).`;
      }
    } catch {
      return "This doesn't look like a Supabase key.";
    }
  }
  return null;
}
