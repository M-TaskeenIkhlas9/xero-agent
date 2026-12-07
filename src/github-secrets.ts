import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
import { splitForGithub } from "./setup.js";

// `npm run github-secrets`: copies .env into this repo's GitHub Actions
// secrets and variables, so the weekly run can use them. Secret values go to
// gh on stdin, never on the command line.

const gh = (args: string[], input?: string) =>
  spawnSync("gh", args, { input, encoding: "utf8", stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });

function fail(text: string): never {
  console.error(text);
  process.exit(1);
}

if (!existsSync(".env")) fail("No .env file. Copy .env.example to .env and fill it in first.");

const view = gh(["repo", "view", "--json", "nameWithOwner,visibility"]);
if (view.error) fail("The GitHub CLI (gh) isn't installed: https://cli.github.com");
if (view.status !== 0) fail(`gh can't see a GitHub repo here: ${view.stderr.trim()}`);
const repo = JSON.parse(view.stdout) as { nameWithOwner: string; visibility: string };

const { secrets, vars, missing } = splitForGithub(parse(readFileSync(".env")));
if (missing.length) {
  fail(`Nothing was copied. The weekly GitHub run needs these in .env first:\n  ${missing.join("\n  ")}`);
}

console.log(`Copying to ${repo.nameWithOwner}:`);
let failed = 0;
for (const [name, value] of secrets) {
  const r = gh(["secret", "set", name], value);
  console.log(`  ${r.status === 0 ? "✔" : "✘"} secret    ${name}${r.status === 0 ? "" : `: ${r.stderr.trim()}`}`);
  if (r.status !== 0) failed++;
}
for (const [name, value] of vars) {
  const r = gh(["variable", "set", name, "--body", value]);
  console.log(`  ${r.status === 0 ? "✔" : "✘"} variable  ${name}${r.status === 0 ? "" : `: ${r.stderr.trim()}`}`);
  if (r.status !== 0) failed++;
}

if (repo.visibility === "PUBLIC") {
  console.log("\nWarning: this repo is public, so anyone can download the weekly client reports. Make it private.");
}
if (failed) fail(`\n${failed} value(s) failed to copy.`);
console.log("\nDone. Test it: GitHub > Actions > Weekly Xero watch > Run workflow.");
