import type { CheckKey, CheckResult, ClientData, Finding } from "../types.js";

export function statusOf(findings: Finding[]): CheckResult["status"] {
  if (findings.some((f) => f.severity === "fix")) return "fix";
  if (findings.length > 0) return "check";
  return "clean";
}

/**
 * If Xero data for this check could not be fetched, return a "check" result
 * saying so. A gap in the data must never look like a clean result.
 */
export function fetchFailure(key: CheckKey, data: ClientData): CheckResult | null {
  const err = data.fetchErrors[key];
  if (!err) return null;
  return {
    key,
    status: "check",
    findings: [{ id: `${key}-fetch`, severity: "check", text: `Couldn't read this from Xero: ${err}` }],
  };
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
