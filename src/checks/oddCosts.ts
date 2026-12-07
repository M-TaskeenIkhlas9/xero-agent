import type { Config } from "../config.js";
import { money } from "../dates.js";
import type { CheckResult, ClientData, Finding } from "../types.js";
import { fetchFailure, round2, statusOf } from "./util.js";

/** Flags expense lines whose last month jumped well above the 3 months before it. Claude explains each jump. */
export function checkOddCosts(data: ClientData, cfg: Config): CheckResult {
  const failed = fetchFailure("oddCosts", data);
  if (failed) return failed;
  if (!data.pnl) return { key: "oddCosts", status: "na", findings: [] };

  const { months, expenses } = data.pnl;
  const findings: Finding[] = [];
  for (const line of expenses) {
    if (line.values.length < 4) continue;
    const current = line.values[line.values.length - 1]!;
    const prior = line.values.slice(-4, -1);
    const avg = prior.reduce((s, x) => s + x, 0) / prior.length;
    if (current < cfg.oddCosts.multiple * avg || current - avg < cfg.oddCosts.minJump) continue;

    findings.push({
      id: `odd-${line.account}`,
      severity: "check",
      text:
        avg < 1
          ? `${line.account}: ${money(current)} in ${months.at(-1)}, a new cost (nothing in the 3 months before).`
          : `${line.account}: ${money(current)} in ${months.at(-1)}, ${(current / avg).toFixed(1)}× the 3-month average of ${money(avg)}.`,
      ai: {
        kind: "oddCost",
        facts: {
          account: line.account,
          months: months.slice(-4),
          amounts: line.values.slice(-4).map(round2),
        },
      },
    });
  }
  return { key: "oddCosts", status: statusOf(findings), findings };
}
