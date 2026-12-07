import { CHECKS } from "../checks/index.js";
import { money } from "../dates.js";
import type { CheckKey, ClientReport, Finding } from "../types.js";

// Email-safe HTML: tables and inline styles only, because mail clients ignore most CSS.

const C = {
  fix: "#D9654B",
  check: "#F2B9A6",
  clean: "#E4DFDA",
  ink: "#1F1B18",
  muted: "#6F6761",
  accent: "#D9765A",
  paper: "#F5F1EC",
  card: "#FFFFFF",
};

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

interface CardStats {
  fix: number;
  check: number;
  clean: number;
  applicable: number;
  amount: number;
}

function stats(reports: ClientReport[], key: CheckKey): CardStats {
  const s: CardStats = { fix: 0, check: 0, clean: 0, applicable: 0, amount: 0 };
  for (const r of reports) {
    const res = r.results.find((x) => x.key === key);
    if (!res || res.status === "na") continue;
    s.applicable += 1;
    s[res.status] += 1;
    s.amount += res.amount ?? 0;
  }
  return s;
}

function headline(key: CheckKey, s: CardStats): string {
  if (s.applicable === 0) return "Not in use";
  if (key === "duplicates") return s.amount > 0 ? `${money(s.amount)} found` : "None found";
  if (key === "debtors") return s.amount > 0 ? `${money(s.amount)} overdue` : "None overdue";
  return `${s.fix + s.check} of ${s.applicable} clients`;
}

function bar(s: CardStats): string {
  const total = Math.max(s.applicable, 1);
  const seg = (n: number, color: string) =>
    n > 0 ? `<td width="${Math.max(6, Math.round((n / total) * 100))}%" style="background:${color};height:8px;border-radius:4px;font-size:0;line-height:0">&nbsp;</td>` : "";
  const cells = seg(s.fix, C.fix) + seg(s.check, C.check) + seg(s.clean, C.clean) || seg(1, C.clean);
  return `<table role="presentation" width="100%" cellspacing="2" cellpadding="0"><tr>${cells}</tr></table>`;
}

function card(n: number, key: CheckKey, title: string, blurb: string, s: CardStats): string {
  return `<td width="25%" valign="top" style="padding:6px">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${C.card};border-radius:12px">
    <tr><td style="padding:14px 12px 4px"><span style="display:inline-block;width:20px;height:20px;border-radius:10px;background:${C.ink};color:#fff;font:700 11px/20px Arial,sans-serif;text-align:center">${n}</span></td></tr>
    <tr><td style="padding:2px 12px;font:700 16px Georgia,serif;color:${C.ink};text-align:center">${esc(title)}</td></tr>
    <tr><td style="padding:2px 12px 12px;font:12px Arial,sans-serif;color:${C.muted};text-align:center;height:30px">${esc(blurb)}</td></tr>
    <tr><td style="padding:0 12px">${bar(s)}</td></tr>
    <tr><td style="padding:10px 12px 14px;font:700 13px Arial,sans-serif;color:${C.fix};text-align:center">${esc(headline(key, s))}</td></tr>
  </table></td>`;
}

function findingRow(title: string, f: Finding): string {
  const dot = f.severity === "fix" ? C.fix : C.check;
  return `<tr><td valign="top" style="padding:6px 8px 6px 0;width:12px"><span style="display:inline-block;width:10px;height:10px;border-radius:5px;background:${dot}"></span></td>
  <td style="padding:4px 0;font:14px/1.45 Arial,sans-serif;color:${C.ink}"><b>${esc(title)}:</b> ${esc(f.text)}${
    f.aiNote ? `<br><span style="color:${C.muted};font-style:italic">AI: ${esc(f.aiNote)}</span>` : ""
  }</td></tr>`;
}

export function renderReport(reports: ClientReport[], opts: { asOf: string; aiModel: string | null }): string {
  const cards = CHECKS.map((c, i) => card(i + 1, c.key, c.title, c.blurb, stats(reports, c.key)));
  const titles = new Map(CHECKS.map((c) => [c.key, c.title]));

  const withIssues = reports.filter((r) => r.results.some((x) => x.findings.length > 0));
  const allClear = reports.filter((r) => !withIssues.includes(r));
  const fixCount = (r: ClientReport) => r.results.reduce((n, x) => n + x.findings.filter((f) => f.severity === "fix").length, 0);
  withIssues.sort((a, b) => fixCount(b) - fixCount(a) || a.name.localeCompare(b.name));

  const clientBlocks = withIssues
    .map((r) => {
      const rows = r.results
        .flatMap((x) => x.findings.map((f) => ({ title: titles.get(x.key)!, f })))
        .sort((a, b) => (a.f.severity === b.f.severity ? 0 : a.f.severity === "fix" ? -1 : 1))
        .map(({ title, f }) => findingRow(title, f))
        .join("");
      return `<tr><td style="padding:8px 6px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${C.card};border-radius:12px">
        <tr><td style="padding:16px 18px 4px;font:700 18px Georgia,serif;color:${C.ink}">${esc(r.name)}</td></tr>
        ${r.summary ? `<tr><td style="padding:0 18px 8px;font:14px/1.45 Arial,sans-serif;color:${C.muted}">${esc(r.summary)}</td></tr>` : ""}
        <tr><td style="padding:0 18px 14px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table></td></tr>
      </table></td></tr>`;
    })
    .join("");

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Xero watch: ${esc(opts.asOf)}</title></head>
<body style="margin:0;background:${C.paper}">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${C.paper}"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" width="680" cellspacing="0" cellpadding="0" style="max-width:680px">
  <tr><td style="text-align:center;font:700 30px Georgia,serif;color:${C.ink}">Your AI <span style="color:${C.accent}">Xero watch team</span></td></tr>
  <tr><td style="text-align:center;padding:6px 0 4px;font:16px Arial,sans-serif;color:${C.ink}">Every client's Xero, <span style="color:${C.accent}">checked every week</span>: ${esc(opts.asOf)}</td></tr>
  <tr><td style="text-align:center;padding:4px 0 14px;font:12px Arial,sans-serif;color:${C.muted}">
    <span style="color:${C.fix}">&#9632;</span> Fix this week &nbsp; <span style="color:${C.check}">&#9632;</span> Worth a check &nbsp; <span style="color:${C.clean}">&#9632;</span> Clean
  </td></tr>
  <tr><td><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>${cards.slice(0, 4).join("")}</tr></table></td></tr>
  <tr><td align="center"><table role="presentation" width="75%" cellspacing="0" cellpadding="0"><tr>${cards.slice(4).map((c) => c.replace('width="25%"', 'width="33%"')).join("")}</tr></table></td></tr>
  <tr><td style="padding:22px 6px 4px;font:700 20px Georgia,serif;color:${C.ink}">By client</td></tr>
  ${clientBlocks || `<tr><td style="padding:8px 6px;font:14px Arial,sans-serif;color:${C.ink}">Nothing to report. Every check is clean.</td></tr>`}
  ${
    allClear.length
      ? `<tr><td style="padding:10px 6px;font:14px Arial,sans-serif;color:${C.muted}"><b style="color:${C.ink}">All clear:</b> ${allClear.map((r) => esc(r.name)).join(", ")}</td></tr>`
      : ""
  }
  <tr><td style="padding:18px 6px;font:11px Arial,sans-serif;color:${C.muted};text-align:center">
    ${reports.length} clients checked. ${opts.aiModel ? `VAT and cost notes by ${esc(opts.aiModel)}. AI notes can be wrong, so check before acting.` : "AI review was off for this run."}
  </td></tr>
</table></td></tr></table></body></html>`;
}
