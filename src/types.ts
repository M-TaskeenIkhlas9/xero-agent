// Normalised data for one client, pulled from Xero (or built by the demo).
// Every check reads only this shape, so checks never talk to Xero directly.

export type Status = "fix" | "check" | "clean" | "na";

export interface BankAccountActivity {
  id: string;
  name: string;
  /** Did any reconciled money move in each window (days counted back from asOf)? */
  last7: boolean;
  days8to14: boolean;
  days15to90: boolean;
}

export interface BillLine {
  description: string;
  accountCode: string;
  accountName: string;
  taxType: string;
  lineAmount: number;
  taxAmount: number;
}

export interface Bill {
  id: string;
  number: string; // supplier's invoice reference
  contactId: string;
  contactName: string;
  date: string; // YYYY-MM-DD
  total: number;
  status: "DRAFT" | "SUBMITTED" | "AUTHORISED" | "PAID";
  lineAmountTypes: "Exclusive" | "Inclusive" | "NoTax";
  lines: BillLine[];
}

export interface Receivable {
  id: string;
  number: string;
  contactId: string;
  contactName: string;
  dueDate: string; // YYYY-MM-DD
  amountDue: number;
}

export interface PayRun {
  id: string;
  status: "Draft" | "Posted";
  paymentDate: string; // YYYY-MM-DD
  periodEnd: string;
  /** Employee tax + NI deducted, and employer NI, across all payslips. */
  employeeTaxes: number;
  employerTaxes: number;
}

export interface PayrollData {
  payRuns: PayRun[];
  /** Credit balance on the PAYE/NI liability account, or null if none was found. */
  payeLiability: number | null;
  payeAccountName: string | null;
}

export interface PnlExpenseLine {
  account: string;
  /** Oldest month first; the last value is the month being checked. */
  values: number[];
}

export interface ClientData {
  tenantId: string;
  name: string;
  asOf: string; // YYYY-MM-DD
  bankAccounts: BankAccountActivity[];
  suspenseAccounts: { name: string; balance: number }[];
  bills: Bill[];
  receivables: Receivable[];
  payroll: PayrollData | null; // null = client not on Xero Payroll (UK)
  pnl: { months: string[]; expenses: PnlExpenseLine[] } | null;
  /** Data that could not be fetched, per check key, so a gap is never shown as "clean". */
  fetchErrors: Partial<Record<CheckKey, string>>;
}

export type CheckKey =
  | "bankFeeds"
  | "suspense"
  | "duplicates"
  | "vat"
  | "debtors"
  | "payroll"
  | "oddCosts";

export interface Finding {
  id: string;
  severity: "fix" | "check";
  text: string;
  /** Set when the finding should go to Claude for a judgement or an explanation. */
  ai?: { kind: "vat" | "oddCost"; facts: Record<string, unknown> };
  /** Filled in by the AI review. */
  aiNote?: string;
}

export interface CheckResult {
  key: CheckKey;
  status: Status;
  /** Money involved (duplicates found, debtors overdue), for the card headline. */
  amount?: number;
  findings: Finding[];
}

export interface ClientReport {
  tenantId: string;
  name: string;
  results: CheckResult[];
  summary?: string; // Claude's two-line summary for the accountant
}
