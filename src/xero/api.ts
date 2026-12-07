import { config } from "../config.js";
import { addDays, lastCompleteMonth, toDay } from "../dates.js";
import type { BankAccountActivity, Bill, CheckKey, ClientData, PayRun, PayrollData, Receivable } from "../types.js";

const ACCOUNTING = "https://api.xero.com/api.xro/2.0/";
const PAYROLL_UK = "https://api.xero.com/payroll.xro/2.0/";

export class XeroError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// ---- Xero report JSON (Reports/TrialBalance, ProfitAndLoss, BankSummary) ----

export interface ReportCell {
  Value: string;
  Attributes?: { Id: string; Value: string }[];
}
export interface ReportRow {
  RowType: "Header" | "Section" | "Row" | "SummaryRow";
  Title?: string;
  Cells?: ReportCell[];
  Rows?: ReportRow[];
}
export interface Report {
  Rows: ReportRow[];
}

export const num = (v: string | undefined): number => {
  const n = parseFloat((v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** Xero sends dates as "2026-11-15T00:00:00" or "/Date(1763164800000+0000)/". */
export function xeroDay(s: string | undefined): string {
  if (!s) return "";
  const ms = /\/Date\((-?\d+)/.exec(s);
  return ms ? toDay(new Date(Number(ms[1]))) : s.slice(0, 10);
}

function headerCells(report: Report): string[] {
  return report.Rows.find((r) => r.RowType === "Header")?.Cells?.map((c) => c.Value) ?? [];
}

/** Every data row, with the title of the section it sits in. */
function dataRows(report: Report): { section: string; cells: ReportCell[] }[] {
  const out: { section: string; cells: ReportCell[] }[] = [];
  for (const r of report.Rows) {
    if (r.RowType === "Section") {
      for (const inner of r.Rows ?? []) {
        if (inner.RowType === "Row" && inner.Cells) out.push({ section: r.Title ?? "", cells: inner.Cells });
      }
    } else if (r.RowType === "Row" && r.Cells) {
      out.push({ section: "", cells: r.Cells });
    }
  }
  return out;
}

const accountIdOf = (c: ReportCell | undefined) =>
  c?.Attributes?.find((a) => /account/i.test(a.Id))?.Value ?? "";

/** Trial balance rows as debit-minus-credit balances (YTD columns when present). */
export function parseTrialBalance(report: Report): { id: string; name: string; section: string; balance: number }[] {
  const header = headerCells(report);
  let dr = header.findIndex((h) => /^ytd debit/i.test(h));
  let cr = header.findIndex((h) => /^ytd credit/i.test(h));
  if (dr < 0 || cr < 0) {
    dr = 1;
    cr = 2;
  }
  return dataRows(report).map(({ section, cells }) => ({
    id: accountIdOf(cells[0]),
    name: cells[0]?.Value ?? "",
    section,
    balance: num(cells[dr]?.Value) - num(cells[cr]?.Value),
  }));
}

/** Bank Summary: which accounts had any cash received or spent in the period. */
export function parseBankSummary(report: Report): Map<string, boolean> {
  const header = headerCells(report);
  const rec = Math.max(1, header.findIndex((h) => /received/i.test(h)));
  const spent = Math.max(2, header.findIndex((h) => /spent/i.test(h)));
  const active = new Map<string, boolean>();
  for (const { cells } of dataRows(report)) {
    const key = accountIdOf(cells[0]) || cells[0]?.Value || "";
    const moved = Math.abs(num(cells[rec]?.Value)) > 0.005 || Math.abs(num(cells[spent]?.Value)) > 0.005;
    active.set(key, moved);
  }
  return active;
}

/** P&L by month: expense lines only, oldest month first. */
export function parseMonthlyPnl(report: Report): { months: string[]; expenses: { account: string; values: number[] }[] } {
  const months = headerCells(report).slice(1).reverse(); // Xero puts the newest month first
  const expenses = dataRows(report)
    .filter(({ section }) => /expense|cost of sales|overhead/i.test(section))
    .map(({ cells }) => ({
      account: cells[0]?.Value ?? "",
      values: cells
        .slice(1)
        .map((c) => num(c.Value))
        .reverse(),
    }))
    .filter((l) => l.account);
  return { months, expenses };
}

// ---- API client ----

interface XInvoice {
  InvoiceID: string;
  InvoiceNumber?: string;
  Contact: { ContactID: string; Name: string };
  DateString?: string;
  Date?: string;
  DueDateString?: string;
  DueDate?: string;
  Status: string;
  LineAmountTypes: string;
  Total: number;
  AmountDue: number;
  LineItems?: { Description?: string; AccountCode?: string; TaxType?: string; LineAmount?: number; TaxAmount?: number }[];
}

export class XeroClient {
  constructor(
    private token: string,
    private tenantId: string,
  ) {}

  private async get<T>(url: string, params: Record<string, string> = {}): Promise<T> {
    const full = `${url}?${new URLSearchParams(params)}`;
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(full, {
        headers: { Authorization: `Bearer ${this.token}`, "xero-tenant-id": this.tenantId, Accept: "application/json" },
      });
      if (res.ok) return (await res.json()) as T;
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= 3) {
        throw new XeroError(res.status, `${res.status} on ${url.replace(/^https:\/\/api\.xero\.com/, "")}: ${(await res.text()).slice(0, 200)}`);
      }
      const wait = Number(res.headers.get("retry-after")) || 2 ** attempt * 2;
      await new Promise((r) => setTimeout(r, wait * 1000));
    }
  }

  private report(name: string, params: Record<string, string>): Promise<Report> {
    return this.get<{ Reports: Report[] }>(`${ACCOUNTING}Reports/${name}`, params).then((r) => r.Reports[0]!);
  }

  private async invoices(where: string, statuses: string, summaryOnly: boolean): Promise<XInvoice[]> {
    const all: XInvoice[] = [];
    for (let page = 1; page <= 50; page++) {
      const { Invoices } = await this.get<{ Invoices: XInvoice[] }>(`${ACCOUNTING}Invoices`, {
        where,
        Statuses: statuses,
        page: String(page),
        pageSize: "100",
        ...(summaryOnly ? { summaryOnly: "true" } : {}),
      });
      all.push(...Invoices);
      if (Invoices.length < 100) break;
    }
    return all;
  }

  async organisation(): Promise<{ countryCode: string }> {
    const r = await this.get<{ Organisations: { CountryCode: string }[] }>(`${ACCOUNTING}Organisation`);
    return { countryCode: r.Organisations[0]?.CountryCode ?? "" };
  }

  async accounts(): Promise<{ id: string; code: string; name: string; type: string; status: string }[]> {
    const r = await this.get<{ Accounts: { AccountID: string; Code?: string; Name: string; Type: string; Status: string }[] }>(
      `${ACCOUNTING}Accounts`,
    );
    return r.Accounts.map((a) => ({ id: a.AccountID, code: a.Code ?? "", name: a.Name, type: a.Type, status: a.Status }));
  }

  async bankActivity(asOf: string, bankAccounts: { id: string; name: string }[]): Promise<BankAccountActivity[]> {
    const windows = [
      [addDays(asOf, -6), asOf],
      [addDays(asOf, -13), addDays(asOf, -7)],
      [addDays(asOf, -89), addDays(asOf, -14)],
    ] as const;
    const maps: Map<string, boolean>[] = [];
    for (const [fromDate, toDate] of windows) {
      maps.push(parseBankSummary(await this.report("BankSummary", { fromDate, toDate })));
    }
    const moved = (m: Map<string, boolean>, a: { id: string; name: string }) => m.get(a.id) ?? m.get(a.name) ?? false;
    return bankAccounts.map((a) => ({
      id: a.id,
      name: a.name,
      last7: moved(maps[0]!, a),
      days8to14: moved(maps[1]!, a),
      days15to90: moved(maps[2]!, a),
    }));
  }

  trialBalance(asOf: string) {
    return this.report("TrialBalance", { date: asOf }).then(parseTrialBalance);
  }

  monthlyPnl(asOf: string) {
    const { from, to } = lastCompleteMonth(asOf);
    return this.report("ProfitAndLoss", { fromDate: from, toDate: to, periods: "3", timeframe: "MONTH" }).then(parseMonthlyPnl);
  }

  async bills(since: string, accountNames: Map<string, string>): Promise<Bill[]> {
    const [y, m, d] = since.split("-").map(Number);
    const raw = await this.invoices(`Type=="ACCPAY" AND Date>=DateTime(${y},${m},${d})`, "DRAFT,SUBMITTED,AUTHORISED,PAID", false);
    return raw.map((i) => ({
      id: i.InvoiceID,
      number: i.InvoiceNumber ?? "",
      contactId: i.Contact.ContactID,
      contactName: i.Contact.Name,
      date: xeroDay(i.DateString ?? i.Date),
      total: i.Total,
      status: i.Status as Bill["status"],
      lineAmountTypes: i.LineAmountTypes as Bill["lineAmountTypes"],
      lines: (i.LineItems ?? []).map((l) => ({
        description: l.Description ?? "",
        accountCode: l.AccountCode ?? "",
        accountName: accountNames.get(l.AccountCode ?? "") ?? l.AccountCode ?? "",
        taxType: l.TaxType ?? "",
        lineAmount: l.LineAmount ?? 0,
        taxAmount: l.TaxAmount ?? 0,
      })),
    }));
  }

  async receivables(): Promise<Receivable[]> {
    const raw = await this.invoices(`Type=="ACCREC"`, "AUTHORISED", true);
    return raw
      .filter((i) => i.AmountDue > 0)
      .map((i) => ({
        id: i.InvoiceID,
        number: i.InvoiceNumber ?? "",
        contactId: i.Contact.ContactID,
        contactName: i.Contact.Name,
        dueDate: xeroDay(i.DueDateString ?? i.DueDate),
        amountDue: i.AmountDue,
      }));
  }

  /** Pay runs paid in the last ~70 days, with tax totals from their payslips. Null if the org has no UK payroll. */
  async payRuns(asOf: string): Promise<PayRun[] | null> {
    type XPayRun = { payRunID: string; payRunStatus: string; paymentDate: string; periodEndDate: string };
    type XPayslip = { totalEmployeeTaxes?: number; totalEmployerTaxes?: number };
    let list: XPayRun[];
    try {
      list = (await this.get<{ payRuns: XPayRun[] }>(`${PAYROLL_UK}PayRuns`)).payRuns ?? [];
    } catch (e) {
      if (e instanceof XeroError && [401, 403, 404].includes(e.status)) return null; // not on Xero Payroll
      throw e;
    }
    const since = addDays(asOf, -70);
    const out: PayRun[] = [];
    for (const r of list) {
      const paymentDate = xeroDay(r.paymentDate);
      if (paymentDate < since) continue;
      const run: PayRun = {
        id: r.payRunID,
        status: r.payRunStatus === "Posted" ? "Posted" : "Draft",
        paymentDate,
        periodEnd: xeroDay(r.periodEndDate),
        employeeTaxes: 0,
        employerTaxes: 0,
      };
      if (run.status === "Posted") {
        const detail = await this.get<{ payRun: { paySlips?: XPayslip[] } }>(`${PAYROLL_UK}PayRuns/${r.payRunID}`);
        for (const s of detail.payRun.paySlips ?? []) {
          run.employeeTaxes += s.totalEmployeeTaxes ?? 0;
          run.employerTaxes += s.totalEmployerTaxes ?? 0;
        }
      }
      out.push(run);
    }
    return out;
  }
}

// ---- One client's data, every section isolated so one failure doesn't hide the rest ----

export async function fetchClientData(client: XeroClient, tenantId: string, name: string, asOf: string): Promise<ClientData> {
  const data: ClientData = {
    tenantId,
    name,
    asOf,
    bankAccounts: [],
    suspenseAccounts: [],
    bills: [],
    receivables: [],
    payroll: null,
    pnl: null,
    fetchErrors: {},
  };
  const fail = (keys: CheckKey[], e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    for (const k of keys) data.fetchErrors[k] = msg;
  };

  let accounts: Awaited<ReturnType<XeroClient["accounts"]>> = [];
  let country = "";
  try {
    accounts = await client.accounts();
    country = (await client.organisation()).countryCode;
  } catch (e) {
    fail(["bankFeeds", "vat"], e);
  }
  const accountNames = new Map(accounts.map((a) => [a.code, a.name]));

  if (!data.fetchErrors.bankFeeds) {
    try {
      const banks = accounts.filter((a) => a.type === "BANK" && a.status === "ACTIVE");
      data.bankAccounts = await client.bankActivity(asOf, banks);
    } catch (e) {
      fail(["bankFeeds"], e);
    }
  }

  let tb: Awaited<ReturnType<XeroClient["trialBalance"]>> = [];
  try {
    tb = await client.trialBalance(asOf);
    data.suspenseAccounts = tb
      .filter((r) => config.suspense.namePattern.test(r.name))
      .map((r) => ({ name: r.name, balance: r.balance }));
  } catch (e) {
    fail(["suspense", "payroll"], e);
  }

  try {
    data.bills = await client.bills(addDays(asOf, -config.duplicates.lookbackDays), accountNames);
  } catch (e) {
    fail(["duplicates", "vat"], e);
  }

  try {
    data.receivables = await client.receivables();
  } catch (e) {
    fail(["debtors"], e);
  }

  try {
    data.pnl = await client.monthlyPnl(asOf);
  } catch (e) {
    fail(["oddCosts"], e);
  }

  if (country === "GB" && process.env.XERO_PAYROLL !== "false" && !data.fetchErrors.payroll) {
    try {
      const runs = await client.payRuns(asOf);
      if (runs) {
        const paye = tb.find((r) => /liabilit/i.test(r.section) && config.payroll.payeAccountPattern.test(r.name));
        const payroll: PayrollData = {
          payRuns: runs,
          payeLiability: paye ? -paye.balance : null, // liabilities are credit balances
          payeAccountName: paye?.name ?? null,
        };
        data.payroll = payroll;
      }
    } catch (e) {
      fail(["payroll"], e);
    }
  }
  return data;
}
