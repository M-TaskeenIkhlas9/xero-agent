import { describe, expect, it } from "vitest";
import { parseBankSummary, parseMonthlyPnl, parseTrialBalance, type Report, xeroDay } from "../src/xero/api.js";

// Shapes follow Xero's Reports JSON: Header row, then Sections holding Rows of Cells.
const cell = (Value: string, accountId?: string) =>
  accountId ? { Value, Attributes: [{ Id: "account", Value: accountId }] } : { Value };

describe("Xero report parsing", () => {
  it("reads trial balance balances from the YTD columns", () => {
    const tb: Report = {
      Rows: [
        { RowType: "Header", Cells: [cell("Account"), cell("Debit"), cell("Credit"), cell("YTD Debit"), cell("YTD Credit")] },
        {
          RowType: "Section",
          Title: "Liabilities",
          Rows: [
            { RowType: "Row", Cells: [cell("PAYE & NI Payable (825)", "a1"), cell(""), cell("3,500.00"), cell(""), cell("3,500.00")] },
            { RowType: "Row", Cells: [cell("Suspense (9999)", "a2"), cell("120.00"), cell(""), cell("1,240.00"), cell("")] },
          ],
        },
      ],
    };
    const rows = parseTrialBalance(tb);
    expect(rows).toEqual([
      { id: "a1", name: "PAYE & NI Payable (825)", section: "Liabilities", balance: -3500 },
      { id: "a2", name: "Suspense (9999)", section: "Liabilities", balance: 1240 },
    ]);
  });

  it("detects bank accounts with and without movement", () => {
    const bs: Report = {
      Rows: [
        { RowType: "Header", Cells: [cell("Bank Accounts"), cell("Opening Balance"), cell("Cash Received"), cell("Cash Spent"), cell("Closing Balance")] },
        {
          RowType: "Section",
          Rows: [
            { RowType: "Row", Cells: [cell("Current", "b1"), cell("100"), cell("50.00"), cell("0.00"), cell("150")] },
            { RowType: "Row", Cells: [cell("Savings", "b2"), cell("900"), cell("0.00"), cell("0.00"), cell("900")] },
            { RowType: "SummaryRow", Cells: [cell("Total")] },
          ],
        },
      ],
    };
    const m = parseBankSummary(bs);
    expect(m.get("b1")).toBe(true);
    expect(m.get("b2")).toBe(false);
  });

  it("turns the monthly P&L into expense lines, oldest month first", () => {
    const pnl: Report = {
      Rows: [
        { RowType: "Header", Cells: [cell(""), cell("Nov 2026"), cell("Oct 2026"), cell("Sep 2026"), cell("Aug 2026")] },
        { RowType: "Section", Title: "Income", Rows: [{ RowType: "Row", Cells: [cell("Sales"), cell("9000"), cell("8000"), cell("8500"), cell("8700")] }] },
        {
          RowType: "Section",
          Title: "Less Operating Expenses",
          Rows: [
            { RowType: "Row", Cells: [cell("Repairs"), cell("3,200.00"), cell("400"), cell("420"), cell("380")] },
            { RowType: "SummaryRow", Cells: [cell("Total Operating Expenses")] },
          ],
        },
      ],
    };
    expect(parseMonthlyPnl(pnl)).toEqual({
      months: ["Aug 2026", "Sep 2026", "Oct 2026", "Nov 2026"],
      expenses: [{ account: "Repairs", values: [380, 420, 400, 3200] }],
    });
  });

  it("reads both Xero date formats", () => {
    expect(xeroDay("2026-11-15T00:00:00")).toBe("2026-11-15");
    expect(xeroDay("/Date(1763164800000+0000)/")).toBe("2025-11-15");
  });
});
