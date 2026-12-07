import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { statusOf } from "../checks/util.js";
import type { ClientReport } from "../types.js";

/** Default is Claude Opus 5.5. Set CLAUDE_MODEL=claude-haiku-5-5 for the cheapest run. */
export const MODEL = process.env.CLAUDE_MODEL ?? "claude-opus-5-5";

const Review = z.object({
  vat: z.array(
    z.object({
      id: z.string(),
      verdict: z.enum(["fix", "check", "fine"]),
      note: z.string().describe("One sentence for the accountant: what is wrong and what to change."),
    }),
  ),
  oddCosts: z.array(
    z.object({
      id: z.string(),
      note: z.string().describe("One sentence: the most likely reason for the jump and what to look at."),
    }),
  ),
  summary: z.string().describe("At most two sentences: the most important things to do for this client this week."),
});

const SYSTEM = `You review UK small-business bookkeeping in Xero for an accountant.
You get the issues that automatic checks found for one client this week.

For each VAT item, judge whether the VAT treatment is wrong ("fix"), unclear and worth a human look ("check"), or actually fine ("fine", e.g. a supplier that legitimately charges VAT on that cost). Use UK VAT rules. When you are not sure, say "check" rather than guess.
For each odd cost, give the most likely reason for the jump (an annual bill, a one-off purchase, a miscoding, a duplicate) and what to look at.
Write plainly and briefly. Refer to amounts and suppliers from the data; never invent figures.`;

/**
 * Asks Claude to judge flagged VAT lines, explain cost jumps and summarise.
 * Changes the report in place. Returns false when the review was skipped.
 */
export async function aiReview(client: Anthropic, report: ClientReport): Promise<boolean> {
  const issues = report.results.flatMap((r) => r.findings.map((f) => ({ check: r.key, ...f })));
  if (issues.length === 0) {
    report.summary = "All clear this week.";
    return true;
  }

  const payload = {
    client: report.name,
    vatItems: issues.filter((f) => f.ai?.kind === "vat").map((f) => ({ id: f.id, ...f.ai!.facts })),
    oddCosts: issues.filter((f) => f.ai?.kind === "oddCost").map((f) => ({ id: f.id, ...f.ai!.facts })),
    otherIssues: issues.filter((f) => !f.ai).map((f) => ({ check: f.check, severity: f.severity, text: f.text })),
  };

  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default", // if a request is declined, the API retries it on a fallback model
    output_config: { effort: "medium", format: betaZodOutputFormat(Review) },
    system: SYSTEM,
    messages: [{ role: "user", content: JSON.stringify(payload, null, 2) }],
  });

  if (response.stop_reason === "refusal" || !response.parsed_output) return false;
  const review = response.parsed_output;

  const vat = new Map(review.vat.map((v) => [v.id, v]));
  const odd = new Map(review.oddCosts.map((o) => [o.id, o]));
  for (const result of report.results) {
    result.findings = result.findings.filter((f) => {
      const v = vat.get(f.id);
      if (v) {
        if (v.verdict === "fine") return false; // Claude cleared it
        f.severity = v.verdict;
        f.aiNote = v.note;
      }
      const o = odd.get(f.id);
      if (o) f.aiNote = o.note;
      return true;
    });
    if (result.status !== "na") result.status = statusOf(result.findings);
  }
  report.summary = review.summary;
  return true;
}
