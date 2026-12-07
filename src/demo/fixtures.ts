// Fictional clients for `npm run demo` and the tests. No real businesses or data.
// The issues planted here match the example graphic: 2 bank feeds, 5 suspense,
// £5,180 duplicates, 6 VAT, £6,900 debtors, 1 payroll, 4 odd costs.

import { addDays } from "../dates.js";
import type { Bill, BillLine, ClientData } from "../types.js";

const NAMES = [
  "Harbour Bakery Ltd",
  "Northgate Plumbing",
  "Bloom & Branch Florists",
  "Quayside Dental",
  "Ridgeway Builders",
  "Copperleaf Café",
  "Elm Street Physio",
  "Fenwick Print Studio",
  "Larkspur Nursery",
  "Oakmoor Garage",
  "Pennant Yoga",
  "Saltmarsh Design",
];

let seq = 0;
const id = (p: string) => `${p}-${++seq}`;

function line(accountName: string, accountCode: string, net: number, taxType = "INPUT2", tax?: number, description = ""): BillLine {
  return {
    description,
    accountCode,
    accountName,
    taxType,
    lineAmount: net,
    taxAmount: tax ?? (taxType === "INPUT2" ? Math.round(net * 20) / 100 : 0),
  };
}

function bill(contactName: string, date: string, lines: BillLine[], extra: Partial<Bill> = {}): Bill {
  const total = lines.reduce((s, l) => s + l.lineAmount + l.taxAmount, 0);
  return {
    id: id("bill"),
    number: id("SUP"),
    contactId: `c-${contactName}`,
    contactName,
    date,
    total: Math.round(total * 100) / 100,
    status: "PAID",
    lineAmountTypes: "Exclusive",
    lines,
    ...extra,
  };
}

/** A tidy client: everything clean. Each demo client starts from this. */
function cleanClient(name: string, asOf: string): ClientData {
  const bills: Bill[] = [];
  // Regular suppliers every 14 days for 84 days, so each has a "usual" tax type.
  for (let d = 84; d >= 0; d -= 14) {
    bills.push(bill("Office Supplies Co", addDays(asOf, -d), [line("Office Expenses", "429", 120 + d)]));
    bills.push(bill("Fresh Produce Wholesale", addDays(asOf, -d - 2), [line("Cost of Goods Sold", "310", 640 + d * 3, "ZERORATEDINPUT")]));
  }
  return {
    tenantId: `t-${name}`,
    name,
    asOf,
    bankAccounts: [
      { id: id("bank"), name: "Business Current Account", last7: true, days8to14: true, days15to90: true },
      { id: id("bank"), name: "Savings Account", last7: false, days8to14: false, days15to90: false },
    ],
    suspenseAccounts: [{ name: "Suspense (9999)", balance: 0 }],
    bills,
    receivables: [
      { id: id("inv"), number: "INV-100", contactId: "cust-1", contactName: "Regular Customer Ltd", dueDate: addDays(asOf, -10), amountDue: 850 },
    ],
    payroll: {
      payRuns: [
        { id: id("pr"), status: "Posted", paymentDate: addDays(asOf, -3), periodEnd: addDays(asOf, -3), employeeTaxes: 2400, employerTaxes: 1100 },
        { id: id("pr"), status: "Posted", paymentDate: addDays(asOf, -63), periodEnd: addDays(asOf, -63), employeeTaxes: 2380, employerTaxes: 1090 },
      ],
      payeLiability: 3500,
      payeAccountName: "PAYE & NI Payable",
    },
    pnl: {
      months: ["Aug 2026", "Sep 2026", "Oct 2026", "Nov 2026"],
      expenses: [
        { account: "Rent", values: [1500, 1500, 1500, 1500] },
        { account: "Repairs & Maintenance", values: [380, 420, 400, 450] },
        { account: "Software", values: [90, 90, 95, 95] },
        { account: "Travel", values: [300, 260, 340, 320] },
      ],
    },
    fetchErrors: {},
  };
}

export function demoClients(asOf: string): ClientData[] {
  seq = 0;
  const c = NAMES.map((n) => cleanClient(n, asOf));
  const [harbour, northgate, bloom, quayside, ridgeway, copper, elm, fenwick, larkspur, oakmoor, pennant, saltmarsh] = c as [
    ClientData, ClientData, ClientData, ClientData, ClientData, ClientData, ClientData, ClientData, ClientData, ClientData, ClientData, ClientData,
  ];

  // Bank feeds: 2 clients
  northgate.bankAccounts[0] = { ...northgate.bankAccounts[0]!, last7: false, days8to14: false };
  copper.bankAccounts[0] = { ...copper.bankAccounts[0]!, last7: false };

  // Suspense: 5 clients
  harbour.suspenseAccounts[0]!.balance = 1240;
  bloom.suspenseAccounts[0]!.balance = 35;
  ridgeway.suspenseAccounts[0]!.balance = 4100;
  fenwick.suspenseAccounts[0]!.balance = -860;
  pennant.suspenseAccounts[0]!.balance = 12;

  // Duplicates: £2,400 + £1,580 + £1,200 = £5,180
  ridgeway.bills.push(
    bill("Builders Merchant Ltd", addDays(asOf, -20), [line("Materials", "320", 2000)]),
    bill("Builders Merchant Ltd", addDays(asOf, -17), [line("Materials", "320", 2000)]),
  );
  const ref = "INV-8812";
  oakmoor.bills.push(
    bill("Parts Direct", addDays(asOf, -30), [line("Parts", "321", 1316.67)], { number: ref }),
    bill("Parts Direct", addDays(asOf, -12), [line("Parts", "321", 1316.67)], { number: ref, status: "AUTHORISED" }),
  );
  saltmarsh.bills.push(
    bill("Studio Lettings", addDays(asOf, -9), [line("Rent", "469", 1000)]),
    bill("Studio Lettings", addDays(asOf, -5), [line("Rent", "469", 1000)], { status: "DRAFT" }),
  );

  // VAT: 6 clients
  harbour.bills.push(bill("Shield Insurance", addDays(asOf, -2), [line("Insurance", "433", 900, "INPUT2", 180, "Annual shop insurance")]));
  quayside.bills.push(bill("The Grand Hotel", addDays(asOf, -4), [line("Entertainment", "420", 640, "INPUT2", 128, "Staff and client dinner")]));
  elm.bills.push(bill("Office Supplies Co", addDays(asOf, -1), [line("Office Expenses", "429", 500, "INPUT2", 150, "Chairs")]));
  larkspur.bills.push(bill("Fresh Produce Wholesale", addDays(asOf, -3), [line("Cost of Goods Sold", "310", 720, "INPUT2", 144, "Fruit and veg")]));
  pennant.bills.push(bill("Bank of Example", addDays(asOf, -5), [line("Bank Fees", "404", 45, "INPUT2", 9, "Monthly card fees")]));
  saltmarsh.bills.push(bill("Office Supplies Co", addDays(asOf, -6), [line("Office Expenses", "429", 260, "EXEMPTINPUT", 0, "Printer paper")]));

  // Debtors: £4,100 + £2,800 = £6,900
  bloom.receivables.push(
    { id: id("inv"), number: "INV-311", contactId: "cust-wed", contactName: "Riverside Weddings", dueDate: addDays(asOf, -75), amountDue: 2300 },
    { id: id("inv"), number: "INV-318", contactId: "cust-wed", contactName: "Riverside Weddings", dueDate: addDays(asOf, -64), amountDue: 1800 },
  );
  fenwick.receivables.push(
    { id: id("inv"), number: "INV-77", contactId: "cust-ev", contactName: "Eventful Promotions", dueDate: addDays(asOf, -95), amountDue: 2800 },
  );

  // Payroll: 1 client (ledger shows more than the pay runs)
  elm.payroll!.payeLiability = 4980;
  // Two clients not on Xero Payroll
  saltmarsh.payroll = null;
  pennant.payroll = null;

  // Odd costs: 4 clients
  ridgeway.pnl!.expenses[1]!.values = [380, 420, 400, 3200]; // repairs
  harbour.pnl!.expenses.push({ account: "Equipment Hire", values: [0, 0, 0, 1850] }); // new cost
  copper.pnl!.expenses[3]!.values = [300, 260, 340, 1460]; // travel
  oakmoor.pnl!.expenses[2]!.values = [90, 90, 95, 1240]; // software

  return c;
}
