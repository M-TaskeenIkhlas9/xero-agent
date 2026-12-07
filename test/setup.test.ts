import { describe, expect, it } from "vitest";
import { emailDomain, isUnset, splitForGithub, supabaseKeyProblem } from "../src/setup.js";
import { supabaseHeaders } from "../src/store/tokens.js";

// Made-up JWT with the given payload (signature irrelevant: only the role is read).
const jwt = (payload: object) =>
  `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;

describe("setup rules", () => {
  it("treats empty and sample values as unset", () => {
    expect(isUnset(undefined)).toBe(true);
    expect(isUnset("  ")).toBe(true);
    expect(isUnset("Xero Watch <watch@yourpractice.co.uk>")).toBe(true);
    expect(isUnset("Watch <watch@smithandco.co.uk>")).toBe(false);
  });

  it("finds the sending domain", () => {
    expect(emailDomain("Xero Watch <Watch@SmithAndCo.co.uk>")).toBe("smithandco.co.uk");
    expect(emailDomain("watch@smithandco.co.uk")).toBe("smithandco.co.uk");
    expect(emailDomain("Xero Watch")).toBeNull();
  });

  it("splits .env into GitHub secrets and variables, listing what the weekly run lacks", () => {
    const { secrets, vars, missing } = splitForGithub({
      XERO_CLIENT_ID: "id",
      XERO_CLIENT_SECRET: "secret",
      RESEND_API_KEY: "re_x",
      REPORT_FROM: "Watch <w@firm.co.uk>",
      REPORT_TO: "you@yourpractice.co.uk", // still the sample
      XERO_EXCLUDE: "",
      XERO_PAYROLL: "false",
      UNRELATED: "x",
    });
    expect(secrets.map(([k]) => k)).toEqual(["XERO_CLIENT_ID", "XERO_CLIENT_SECRET", "RESEND_API_KEY"]);
    expect(vars).toEqual([
      ["REPORT_FROM", "Watch <w@firm.co.uk>"],
      ["XERO_PAYROLL", "false"],
    ]);
    expect(missing).toEqual(["SUPABASE_URL", "SUPABASE_SERVICE_KEY", "REPORT_TO"]);
  });

  it("rejects Supabase keys that cannot save the Xero login", () => {
    expect(supabaseKeyProblem(jwt({ role: "service_role" }))).toBeNull();
    expect(supabaseKeyProblem("sb_secret_abc")).toBeNull();
    expect(supabaseKeyProblem(jwt({ role: "anon" }))).toMatch(/role is "anon"/);
    expect(supabaseKeyProblem("sb_publishable_abc")).toMatch(/publishable/);
    expect(supabaseKeyProblem("eyJnot-a-jwt")).toMatch(/doesn't look like/);
  });

  it("sends new-style Supabase keys in the apikey header only", () => {
    expect(supabaseHeaders("sb_secret_abc")).toEqual({ apikey: "sb_secret_abc" });
    const legacy = jwt({ role: "service_role" });
    expect(supabaseHeaders(legacy)).toEqual({ apikey: legacy, Authorization: `Bearer ${legacy}` });
  });
});
