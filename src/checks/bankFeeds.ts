import type { CheckResult, ClientData, Finding } from "../types.js";
import { fetchFailure, statusOf } from "./util.js";

/**
 * Xero has no public "feed last refreshed" signal, so this looks at reconciled
 * activity instead: an account that was busy in the last 90 days but has gone
 * quiet either has a broken feed or is behind on reconciliation. Both need a look.
 */
export function checkBankFeeds(data: ClientData): CheckResult {
  const failed = fetchFailure("bankFeeds", data);
  if (failed) return failed;

  const findings: Finding[] = [];
  for (const acc of data.bankAccounts) {
    const everActive = acc.last7 || acc.days8to14 || acc.days15to90;
    if (!everActive || acc.last7) continue; // dormant account, or fine
    if (acc.days8to14) {
      findings.push({
        id: `bank-${acc.id}`,
        severity: "check",
        text: `${acc.name}: no reconciled activity in the last 7 days. The feed may have stopped, or reconciliation is behind.`,
      });
    } else {
      findings.push({
        id: `bank-${acc.id}`,
        severity: "fix",
        text: `${acc.name}: no reconciled activity for 14+ days, though it was active before. Check the bank feed connection in Xero.`,
      });
    }
  }
  return { key: "bankFeeds", status: statusOf(findings), findings };
}
