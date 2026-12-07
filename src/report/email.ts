/** Sends the report through Resend (free tier: 3,000 emails a month). */
export async function sendReportEmail(html: string, subject: string): Promise<void> {
  const { RESEND_API_KEY, REPORT_FROM, REPORT_TO } = process.env;
  if (!RESEND_API_KEY || !REPORT_FROM || !REPORT_TO) {
    throw new Error("Email needs RESEND_API_KEY, REPORT_FROM and REPORT_TO in .env (or run with --no-email).");
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: REPORT_FROM,
      to: REPORT_TO.split(",").map((s) => s.trim()),
      subject,
      html,
    }),
  });
  if (!res.ok) throw new Error(`Email failed: ${res.status} ${await res.text()}`);
}
