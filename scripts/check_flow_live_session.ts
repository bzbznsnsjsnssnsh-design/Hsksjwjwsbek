import fs from "fs";
import path from "path";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";
import { fetchRealFlowSessionContext, fetchRealFlowModels, discoverRemoteFlowProjects } from "../server/googleFlowRpcClient.ts";

async function run() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  if (!fs.existsSync(cookiePath)) {
    console.error("Cookies file not found at " + cookiePath);
    process.exit(1);
  }
  const rawCookies = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookies);
  console.log("Parsed cookies keys:", Object.keys(parsed.cookiesMap));
  console.log("Has Google session:", parsed.hasGoogleSession);
  console.log("Has Flow OSID:", parsed.hasFlowOsid);

  console.log("\nFetching session context...");
  const ctx = await fetchRealFlowSessionContext(parsed.cookiesMap, "/");
  console.log("Session Context:", {
    authenticated: ctx.authenticated,
    email: ctx.email,
    actionRequired: ctx.actionRequired,
    actionRequiredReason: ctx.actionRequiredReason,
    hasXsrfToken: Boolean(ctx.xsrfToken),
    buildLabel: ctx.buildLabel,
  });

  if (!ctx.authenticated) {
    console.log("Not authenticated. Exiting.");
    return;
  }

  console.log("\nFetching real flow models via HTrJv...");
  const models = await fetchRealFlowModels(parsed.cookiesMap, ctx);
  console.log("Discovered Models (" + models.length + "):");
  for (const m of models) {
    console.log(`  - internalModelId: "${m.internalModelId}", displayName: "${m.displayName}", description: "${m.description || ''}"`);
  }

  console.log("\nDiscovering remote projects...");
  const projects = await discoverRemoteFlowProjects(parsed.cookiesMap, ctx);
  console.log(`Discovered ${projects.length} project(s):`);
  for (const p of projects) {
    console.log(`  - Project ID: ${p.flowProjectId}, Name: "${p.name}", URL: ${p.flowProjectUrl}`);
  }
}

run().catch(console.error);
