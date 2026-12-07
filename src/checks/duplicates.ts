import type { Config } from "../config.js";
import { addDays, daysBetween, money } from "../dates.js";
import type { Bill, CheckResult, ClientData, Finding } from "../types.js";
import { fetchFailure, round2, statusOf } from "./util.js";

const normRef = (s: string) => s.replace(/[^a-z0-9]/gi, "").toLowerCase();

export function checkDuplicates(data: ClientData, cfg: Config): CheckResult {
  const failed = fetchFailure("duplicates", data);
  if (failed) return failed;

  const since = addDays(data.asOf, -cfg.duplicates.lookbackDays);
  const bySupplier = new Map<string, Bill[]>();
  for (const b of data.bills) {
    if (b.date < since || b.total < cfg.duplicates.minAmount) continue;
    const list = bySupplier.get(b.contactId) ?? [];
    list.push(b);
    bySupplier.set(b.contactId, list);
  }

  const findings: Finding[] = [];
  let amount = 0;
  for (const bills of bySupplier.values()) {
    bills.sort((a, b) => a.date.localeCompare(b.date));
    const counted = new Set<string>();
    for (let i = 0; i < bills.length; i++) {
      for (let j = i + 1; j < bills.length; j++) {
        const a = bills[i]!;
        const b = bills[j]!;
        if (counted.has(b.id)) continue;
        const sameRef = normRef(a.number) !== "" && normRef(a.number) === normRef(b.number);
        const sameAmountClose =
          Math.abs(a.total - b.total) < 0.01 && daysBetween(a.date, b.date) <= cfg.duplicates.windowDays;
        if (!sameRef && !sameAmountClose) continue;

        counted.add(b.id);
        amount += b.total;
        const bothPaid = a.status === "PAID" && b.status === "PAID";
        const bothLive = [a, b].every((x) => x.status === "AUTHORISED" || x.status === "PAID");
        const why = sameRef ? `same reference "${a.number}"` : `same amount ${daysBetween(a.date, b.date)} days apart`;
        findings.push({
          id: `dup-${a.id}-${b.id}`,
          severity: bothLive ? "fix" : "check",
          text:
            `${a.contactName}: two bills for ${money(b.total)} (${a.date} and ${b.date}, ${why})` +
            (bothPaid ? ". Both are already paid." : "."),
        });
      }
    }
  }
  return { key: "duplicates", status: statusOf(findings), amount: round2(amount), findings };
}
