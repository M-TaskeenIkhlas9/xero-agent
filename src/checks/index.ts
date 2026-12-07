import type { Config } from "../config.js";
import type { CheckKey, CheckResult, ClientData } from "../types.js";
import { checkBankFeeds } from "./bankFeeds.js";
import { checkDebtors } from "./debtors.js";
import { checkDuplicates } from "./duplicates.js";
import { checkOddCosts } from "./oddCosts.js";
import { checkPayroll } from "./payroll.js";
import { checkSuspense } from "./suspense.js";
import { checkVat } from "./vat.js";

/** Card titles and one-line descriptions, in report order. */
export const CHECKS: { key: CheckKey; title: string; blurb: string }[] = [
  { key: "bankFeeds", title: "Bank feeds", blurb: "Accounts that stopped importing" },
  { key: "suspense", title: "Suspense", blurb: "Anything left in suspense" },
  { key: "duplicates", title: "Duplicates", blurb: "Bills entered or paid twice" },
  { key: "vat", title: "VAT", blurb: "Rates that don't fit the cost" },
  { key: "debtors", title: "Debtors", blurb: "Customers who stopped paying" },
  { key: "payroll", title: "Payroll", blurb: "PAYE that doesn't match" },
  { key: "oddCosts", title: "Odd costs", blurb: "Big jumps on the last 3 months" },
];

export function runChecks(data: ClientData, cfg: Config): CheckResult[] {
  return [
    checkBankFeeds(data),
    checkSuspense(data, cfg),
    checkDuplicates(data, cfg),
    checkVat(data, cfg),
    checkDebtors(data, cfg),
    checkPayroll(data, cfg),
    checkOddCosts(data, cfg),
  ];
}
