import type { Config } from "../config.js";
import { money } from "../dates.js";
import type { CheckResult, ClientData, Finding } from "../types.js";
import { fetchFailure, statusOf } from "./util.js";

export function checkSuspense(data: ClientData, cfg: Config): CheckResult {
  const failed = fetchFailure("suspense", data);
  if (failed) return failed;

  const findings: Finding[] = data.suspenseAccounts
    .filter((a) => Math.abs(a.balance) >= 0.01)
    .map((a) => ({
      id: `suspense-${a.name}`,
      severity: Math.abs(a.balance) <= cfg.suspense.smallBalance ? "check" : "fix",
      text: `${a.name} holds ${money(a.balance)}. Move these items to the right accounts.`,
    }));
  return { key: "suspense", status: statusOf(findings), findings };
}
