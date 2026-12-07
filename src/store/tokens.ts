import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** Xero OAuth token set. Xero rotates the refresh token on every refresh, so it must be saved every time. */
export interface XeroTokens {
  access_token: string;
  refresh_token: string;
  /** Milliseconds since epoch. */
  expires_at: number;
  scope: string;
}

export interface TokenStore {
  load(): Promise<XeroTokens | null>;
  save(tokens: XeroTokens): Promise<void>;
}

/** Local file: fine on your own computer. */
export class FileTokenStore implements TokenStore {
  constructor(private path = "data/tokens.json") {}

  async load(): Promise<XeroTokens | null> {
    try {
      return JSON.parse(await readFile(this.path, "utf8")) as XeroTokens;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }

  async save(tokens: XeroTokens): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    await writeFile(this.path, JSON.stringify(tokens, null, 2), { mode: 0o600 });
  }
}

/**
 * Supabase table (see supabase/schema.sql): needed when the weekly run happens
 * on GitHub Actions, because each run starts on a fresh machine.
 */
export class SupabaseTokenStore implements TokenStore {
  constructor(
    private url: string,
    private serviceKey: string,
    private rowId = "main",
  ) {}

  private headers() {
    return { ...supabaseHeaders(this.serviceKey), "Content-Type": "application/json" };
  }

  async load(): Promise<XeroTokens | null> {
    const res = await fetch(`${this.url}/rest/v1/xero_tokens?id=eq.${this.rowId}&select=token`, {
      headers: this.headers(),
    });
    if (!res.ok) throw new Error(`Supabase load failed: ${res.status} ${await res.text()}`);
    const rows = (await res.json()) as { token: XeroTokens }[];
    return rows[0]?.token ?? null;
  }

  async save(tokens: XeroTokens): Promise<void> {
    const res = await fetch(`${this.url}/rest/v1/xero_tokens`, {
      method: "POST",
      headers: { ...this.headers(), Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ id: this.rowId, token: tokens, updated_at: new Date().toISOString() }),
    });
    if (!res.ok) throw new Error(`Supabase save failed: ${res.status} ${await res.text()}`);
  }
}

/**
 * Legacy service_role keys are JWTs and go in both headers. The newer
 * sb_secret_ keys are not JWTs and go in the apikey header only.
 */
export function supabaseHeaders(key: string): Record<string, string> {
  return key.startsWith("eyJ") ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
}

export function tokenStoreFromEnv(): TokenStore {
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (SUPABASE_URL && SUPABASE_SERVICE_KEY) return new SupabaseTokenStore(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  return new FileTokenStore();
}
