// Every threshold in one place. Tune these after the first few weekly runs.

export const config = {
  suspense: {
    /** Balances at or under this are "check" rather than "fix". */
    smallBalance: 50,
    namePattern: /suspense/i,
  },
  duplicates: {
    lookbackDays: 90,
    /** Two bills from one supplier for the same amount this many days apart or less. */
    windowDays: 10,
    minAmount: 1,
  },
  vat: {
    /** Only lines on bills dated in the last N days are reviewed. */
    lookbackDays: 7,
    /** VAT amount off from the standard 20% by more than this is flagged. */
    amountTolerance: 1,
    /** Account names where standard-rate input VAT is usually wrong (UK). */
    usuallyNoVat: /insurance|bank (charges|fees)|interest|wages|salar|pension|business rates|donation|fines|penalt/i,
    blockedInputVat: /entertain/i,
    standardTaxTypes: ["INPUT2"],
  },
  debtors: {
    overdueDays: 60,
    /** A single customer owing more than this, or anything 90+ days overdue, is "fix". */
    bigBalance: 5000,
    seriousDays: 90,
  },
  payroll: {
    /** Difference between pay runs and the ledger that is ignored (rounding). */
    tolerance: 1,
    /** A difference above this share of the expected amount is "fix", below is "check". */
    fixShare: 0.1,
    payeAccountPattern: /paye|hmrc|national insurance/i,
    /** Day of the month HMRC must receive payment (22nd for electronic payments). */
    hmrcDueDay: 22,
  },
  oddCosts: {
    /** This month must be at least this many times the 3-month average... */
    multiple: 2,
    /** ...and at least this much above it in £. */
    minJump: 500,
  },
};

export type Config = typeof config;
