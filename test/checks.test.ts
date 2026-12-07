import { describe, expect, it, vi } from "vitest";
import { aiReview } from "../src/ai/review.js";
import { runChecks } from "../src/checks/index.js";
import { checkPayroll } from "../src/checks/payroll.js";
import { config } from "../src/config.js";
import { lastCompleteMonth, money, taxMonthStart } from "../src/dates.js";
import { demoClients } from "../src/demo/fixtures.js";
import type { CheckKey, ClientReport } from "../src/types.js";

const AS_OF = "2026-12-03";
const reports = (asOf = AS_OF): ClientReport[] =>
  demoClients(asOf).map((d) => ({ tenantId: d.tenantId, name: d.name, results: runChecks(d, config) }));

const flagged = (rs: ClientReport[], key: CheckKey) =>
  rs.filter((r) => ["fix", "check"].includes(r.results.find((x) => x.key === key)!.status)).length;
const amount = (rs: ClientReport[], key: CheckKey) =>
  rs.reduce((s, r) => s + (r.results.find((x) => x.key === key)!.amount ?? 0), 0);

describe("checks on the demo clients", () => {
  it("finds exactly the planted issues", () => {
    const rs = reports();
    expect(flagged(rs, "bankFeeds")).toBe(2);
    expect(flagged(rs, "suspense")).toBe(5);
    expect(amount(rs, "duplicates")).toBe(5180);
    expect(flagged(rs, "vat")).toBe(6);
    expect(amount(rs, "debtors")).toBe(6900);
    expect(flagged(rs, "payroll")).toBe(1);
    expect(flagged(rs, "oddCosts")).toBe(4);
  });

  it("gives the same counts on any day of the month", () => {
    for (const day of ["2026-12-05", "2026-12-06", "2026-12-15", "2026-12-21", "2026-12-22", "2027-01-31"]) {
      const rs = reports(day);
      expect(flagged(rs, "payroll"), day).toBe(1);
      expect(amount(rs, "duplicates"), day).toBe(5180);
    }
  });

  it("never reports a check as clean when Xero data could not be read", () => {
    const [client] = demoClients(AS_OF);
    client!.fetchErrors.suspense = "403 on /Reports/TrialBalance";
    const res = runChecks(client!, config).find((r) => r.key === "suspense")!;
    expect(res.status).toBe("check");
    expect(res.findings[0]!.text).toContain("Couldn't read");
  });

  it("marks payroll not-in-use for clients without Xero Payroll", () => {
    const client = demoClients(AS_OF).find((c) => c.name === "Pennant Yoga")!;
    expect(checkPayroll(client, config).status).toBe("na");
  });

  it("flags a draft pay run whose payment date has passed", () => {
    const client = demoClients(AS_OF)[0]!;
    client.payroll!.payRuns.push({ id: "d1", status: "Draft", paymentDate: "2026-11-28", periodEnd: "2026-11-30", employeeTaxes: 0, employerTaxes: 0 });
    expect(checkPayroll(client, config).status).toBe("fix");
  });
});

describe("dates", () => {
  it("works out UK tax months (6th to 5th)", () => {
    expect(taxMonthStart("2026-12-03")).toBe("2026-11-06");
    expect(taxMonthStart("2026-12-06")).toBe("2026-12-06");
    expect(taxMonthStart("2026-01-02")).toBe("2025-12-06");
  });
  it("finds the last complete month", () => {
    expect(lastCompleteMonth("2026-12-03")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(lastCompleteMonth("2026-03-15")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
  it("formats money with the sign before the £", () => {
    expect(money(-860)).toBe("-£860");
    expect(money(5180)).toBe("£5,180");
  });
});

describe("AI review", () => {
  it("drops VAT items Claude clears, upgrades ones it confirms, and keeps the rest", async () => {
    const report = reports().find((r) => r.name === "Harbour Bakery Ltd")!;
    const vat = report.results.find((r) => r.key === "vat")!;
    const odd = report.results.find((r) => r.key === "oddCosts")!;
    const fake = {
      beta: {
        messages: {
          parse: vi.fn().mockResolvedValue({
            stop_reason: "end_turn",
            parsed_output: {
              vat: [{ id: vat.findings[0]!.id, verdict: "fix", note: "Insurance is exempt: recode to No VAT." }],
              oddCosts: [{ id: odd.findings[0]!.id, note: "Looks like a one-off hire." }],
              summary: "Clear the suspense balance and recode the insurance bill.",
            },
          }),
        },
      },
    };
    await aiReview(fake as never, report);
    expect(vat.status).toBe("fix");
    expect(vat.findings[0]!.aiNote).toContain("exempt");
    expect(odd.findings[0]!.aiNote).toContain("one-off");
    expect(report.summary).toContain("suspense");

    const fine = reports().find((r) => r.name === "Pennant Yoga")!;
    const fineVat = fine.results.find((r) => r.key === "vat")!;
    fake.beta.messages.parse.mockResolvedValue({
      stop_reason: "end_turn",
      parsed_output: { vat: [{ id: fineVat.findings[0]!.id, verdict: "fine", note: "ok" }], oddCosts: [], summary: "s" },
    });
    await aiReview(fake as never, fine);
    expect(fineVat.findings).toHaveLength(0);
    expect(fineVat.status).toBe("clean");
  });

  it("skips the API call for a client with nothing flagged", async () => {
    const report: ClientReport = { tenantId: "t", name: "Tidy Ltd", results: [] };
    const parse = vi.fn();
    await aiReview({ beta: { messages: { parse } } } as never, report);
    expect(parse).not.toHaveBeenCalled();
    expect(report.summary).toBe("All clear this week.");
  });
});
