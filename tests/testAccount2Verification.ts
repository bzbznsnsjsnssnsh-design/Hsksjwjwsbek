import fs from "fs";
import path from "path";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";
import { fetchRealFlowSessionContext, discoverRemoteFlowProjects, createRemoteFlowProject } from "../server/googleFlowRpcClient.ts";

async function run() {
  const account2Path = path.resolve(process.cwd(), "data/google_flow_account_2_cookies.txt");
  if (!fs.existsSync(account2Path)) {
    console.error("Account 2 cookies file missing");
    process.exit(1);
  }

  const raw = fs.readFileSync(account2Path, "utf-8");
  const session = new GoogleFlowSession();
  const parsed = session.parseCredentials(raw);

  console.log("Account 2 parsed credentials summary:");
  console.log("  hasGoogleSession:", parsed.hasGoogleSession);
  console.log("  hasFlowOsid:", parsed.hasFlowOsid);
  console.log("  keys present:", Object.keys(parsed.cookiesMap));

  console.log("\nAttempting fetchRealFlowSessionContext for Account 2...");
  const ctx = await fetchRealFlowSessionContext(parsed.cookiesMap, "/");
  console.log("Account 2 Session Context Result:");
  console.log("  authenticated:", ctx.authenticated);
  console.log("  email:", ctx.email ? ctx.email.slice(0, 3) + "***@" + ctx.email.split("@")[1] : "None");
  console.log("  actionRequired:", ctx.actionRequired);
  console.log("  actionRequiredReason:", ctx.actionRequiredReason);
  console.log("  hasXsrfToken:", Boolean(ctx.xsrfToken));

  if (!ctx.authenticated) {
    console.log("Session not authenticated on flow.google.com");
    return;
  }

  console.log("\nDiscovering remote Google Flow projects for Account 2...");
  let projects = await discoverRemoteFlowProjects(parsed.cookiesMap, ctx);
  console.log(`Discovered ${projects.length} project(s) for Account 2:`);
  for (const p of projects) {
    console.log(`  - Project: ${p.name} | ID: ${p.flowProjectId} | URL: ${p.flowProjectUrl}`);
  }

  if (projects.length === 0) {
    console.log("No existing projects found for Account 2. Creating one...");
    const created = await createRemoteFlowProject(parsed.cookiesMap, "Novel to Manga Studio - Acc 2", ctx);
    console.log("Created project for Account 2:", created);
  }
}

run().catch((err) => {
  console.error("Test error:", err?.message || err);
  process.exit(1);
});
