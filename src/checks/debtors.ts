import type { Config } from "../config.js";
import { daysBetween, money } from "../dates.js";
import type { CheckResult, ClientData, Finding } from "../types.js";
import { fetchFailure, round2, statusOf } from "./util.js";

export function checkDebtors(data: ClientData, cfg: Config): CheckResult {
  const failed = fetchFailure("debtors", data);
  if (failed) return failed;

  const byContact = new Map<string, { name: string; total: number; oldest: number; count: number }>();
  for (const r of data.receivables) {
    const late = daysBetween(r.dueDate, data.asOf);
    if (r.amountDue <= 0 || late < cfg.debtors.overdueDays) continue;
    const c = byContact.get(r.contactId) ?? { name: r.contactName, total: 0, oldest: 0, count: 0 };
    c.total += r.amountDue;
    c.oldest = Math.max(c.oldest, late);
    c.count += 1;
    byContact.set(r.contactId, c);
  }

  let amount = 0;
  const findings: Finding[] = [...byContact.entries()]
    .sort((a, b) => b[1].total - a[1].total)
    .map(([id, c]) => {
      amount += c.total;
      const serious = c.total > cfg.debtors.bigBalance || c.oldest >= cfg.debtors.seriousDays;
      return {
        id: `debtor-${id}`,
        severity: serious ? "fix" : "check",
        text: `${c.name} owes ${money(c.total)} across ${c.count} invoice${c.count > 1 ? "s" : ""}, oldest ${c.oldest} days overdue.`,
      };
    });
  return { key: "debtors", status: statusOf(findings), amount: round2(amount), findings };
}
