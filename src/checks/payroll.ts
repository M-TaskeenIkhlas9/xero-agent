import type { Config } from "../config.js";
import { addDays, money, parseDay, taxMonthStart } from "../dates.js";
import type { CheckResult, ClientData, Finding } from "../types.js";
import { fetchFailure, round2, statusOf } from "./util.js";

/**
 * Two tests:
 * 1. Draft pay runs whose payment date has passed.
 * 2. The PAYE liability balance should equal the tax and NI from pay runs that
 *    HMRC hasn't been paid for yet: this tax month's, plus last tax month's
 *    until the 22nd payment date.
 * Employment Allowance, CIS and student loans can explain small differences,
 * so a gap under `fixShare` of the expected amount is only "worth a check".
 */
export function checkPayroll(data: ClientData, cfg: Config): CheckResult {
  const failed = fetchFailure("payroll", data);
  if (failed) return failed;
  if (!data.payroll) return { key: "payroll", status: "na", findings: [] };

  const { payRuns, payeLiability, payeAccountName } = data.payroll;
  const findings: Finding[] = [];

  for (const run of payRuns) {
    if (run.status === "Draft" && run.paymentDate < data.asOf) {
      findings.push({
        id: `payrun-${run.id}`,
        severity: "fix",
        text: `Pay run for the period ending ${run.periodEnd} is still a draft, but its payment date (${run.paymentDate}) has passed.`,
      });
    }
  }

  const posted = payRuns.filter((r) => r.status === "Posted");
  if (posted.length > 0) {
    const thisMonth = taxMonthStart(data.asOf);
    const day = parseDay(data.asOf).getUTCDate();
    const lastMonthUnpaid = day >= 6 && day < cfg.payroll.hmrcDueDay;
    const from = lastMonthUnpaid ? taxMonthStart(addDays(thisMonth, -1)) : thisMonth;
    const expected = round2(
      posted
        .filter((r) => r.paymentDate >= from && r.paymentDate <= data.asOf)
        .reduce((s, r) => s + r.employeeTaxes + r.employerTaxes, 0),
    );

    if (payeLiability === null) {
      findings.push({
        id: "paye-account",
        severity: "check",
        text: "No PAYE/NI liability account found in the trial balance, so pay runs couldn't be matched to the ledger.",
      });
    } else {
      const diff = round2(payeLiability - expected);
      if (Math.abs(diff) > cfg.payroll.tolerance) {
        const big = Math.abs(diff) > cfg.payroll.fixShare * Math.max(expected, 1);
        findings.push({
          id: "paye-diff",
          severity: big ? "fix" : "check",
          text: `${payeAccountName ?? "PAYE liability"} shows ${money(payeLiability)}, but unpaid pay runs add up to ${money(expected)} (difference ${money(diff)}).`,
        });
      }
    }
  }
  return { key: "payroll", status: statusOf(findings), findings };
}
