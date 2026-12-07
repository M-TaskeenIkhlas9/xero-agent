import "dotenv/config";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { tokenStoreFromEnv } from "./store/tokens.js";
import { connections, consentUrl, exchangeCode, redirectUri } from "./xero/auth.js";

// One-time setup: log in to Xero, tick every client organisation, and the
// tokens are saved so the weekly run can work on its own.

const store = tokenStoreFromEnv();
const state = randomBytes(16).toString("hex");
const callback = new URL(redirectUri());

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", callback.origin);
  if (url.pathname !== callback.pathname) {
    res.writeHead(302, { Location: consentUrl(state) }).end();
    return;
  }
  try {
    if (url.searchParams.get("state") !== state) throw new Error("State mismatch: start again with npm run connect.");
    const err = url.searchParams.get("error");
    if (err) throw new Error(`Xero said: ${err}`);
    const tokens = await exchangeCode(url.searchParams.get("code") ?? "");
    await store.save(tokens);
    const orgs = await connections(tokens.access_token);

    const list = orgs.map((o) => `<li>${o.tenantName.replace(/</g, "&lt;")}</li>`).join("");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(
      `<h2>Connected to ${orgs.length} Xero organisations</h2><ul>${list}</ul><p>You can close this tab.</p>`,
    );
    console.log(`Connected ${orgs.length} organisations:\n${orgs.map((o) => `  - ${o.tenantName}`).join("\n")}`);
    console.log("Saved. Run `npm run weekly -- --no-email` to try a check.");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }).end(msg);
    console.error(msg);
    process.exitCode = 1;
  }
  server.close();
});

server.listen(Number(callback.port || 80), callback.hostname, () => {
  console.log(`Open this link and tick every client organisation you want checked:\n\n  ${callback.origin}/\n`);
});
