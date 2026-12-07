import type { Config } from "../config.js";
import { addDays, money } from "../dates.js";
import type { Bill, BillLine, CheckResult, ClientData, Finding } from "../types.js";
import { fetchFailure, round2, statusOf } from "./util.js";

/** Most common tax type per supplier + account, only when it has been used 3+ times. */
function usualTaxTypes(bills: Bill[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const b of bills) {
    for (const l of b.lines) {
      const key = `${b.contactId}|${l.accountCode}`;
      const m = counts.get(key) ?? new Map<string, number>();
      m.set(l.taxType, (m.get(l.taxType) ?? 0) + 1);
      counts.set(key, m);
    }
  }
  const usual = new Map<string, string>();
  for (const [key, m] of counts) {
    const [top, n] = [...m.entries()].sort((a, b) => b[1] - a[1])[0]!;
    const total = [...m.values()].reduce((s, x) => s + x, 0);
    if (n >= 3 && n / total >= 0.75) usual.set(key, top);
  }
  return usual;
}

function expectedStandardVat(bill: Bill, line: BillLine): number {
  if (bill.lineAmountTypes === "Exclusive") return line.lineAmount * 0.2;
  if (bill.lineAmountTypes === "Inclusive") return line.lineAmount / 6;
  return 0;
}

/**
 * Code finds lines that look wrong; Claude then judges each one (run.ts) and
 * can dismiss it, keep it as "check", or raise it to "fix".
 */
export function checkVat(data: ClientData, cfg: Config): CheckResult {
  const failed = fetchFailure("vat", data);
  if (failed) return failed;

  const since = addDays(data.asOf, -cfg.vat.lookbackDays);
  const usual = usualTaxTypes(data.bills);
  const findings: Finding[] = [];

  for (const bill of data.bills) {
    if (bill.date < since) continue;
    bill.lines.forEach((line, idx) => {
      const reasons: string[] = [];
      const standard = cfg.vat.standardTaxTypes.includes(line.taxType);

      if (standard && cfg.vat.usuallyNoVat.test(line.accountName)) {
        reasons.push(`20% VAT claimed on "${line.accountName}", which is usually exempt or outside the scope of VAT`);
      }
      if (standard && cfg.vat.blockedInputVat.test(line.accountName)) {
        reasons.push(`VAT claimed on "${line.accountName}"; input VAT on entertaining is usually blocked`);
      }
      if (standard) {
        const expected = expectedStandardVat(bill, line);
        if (Math.abs(line.taxAmount - expected) > cfg.vat.amountTolerance) {
          reasons.push(`VAT is ${money(line.taxAmount)} but 20% would be ${money(expected)}`);
        }
      }
      const usualType = usual.get(`${bill.contactId}|${line.accountCode}`);
      if (usualType && usualType !== line.taxType) {
        reasons.push(`this supplier is usually coded ${usualType}, this line is ${line.taxType}`);
      }
      if (reasons.length === 0) return;

      findings.push({
        id: `vat-${bill.id}-${idx}`,
        severity: "check",
        text: `${bill.contactName} ${bill.number || ""} (${bill.date}), ${line.description || line.accountName}: ${reasons.join("; ")}.`,
        ai: {
          kind: "vat",
          facts: {
            supplier: bill.contactName,
            date: bill.date,
            description: line.description,
            account: line.accountName,
            taxType: line.taxType,
            net: round2(line.lineAmount),
            vat: round2(line.taxAmount),
            amountsAre: bill.lineAmountTypes,
            usualTaxTypeForSupplier: usualType ?? null,
            flaggedBecause: reasons,
          },
        },
      });
    });
  }
  return { key: "vat", status: statusOf(findings), findings };
}
