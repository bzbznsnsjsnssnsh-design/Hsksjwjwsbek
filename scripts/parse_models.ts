import fs from "fs";
import path from "path";
import { fetchRealFlowSessionContext, executeRealFlowBatchRpc } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

async function run() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);
  const ctx = await fetchRealFlowSessionContext(parsed.cookiesMap, "/");
  const res = await executeRealFlowBatchRpc({
    rpcId: "HTrJv",
    payload: [],
    cookiesMap: parsed.cookiesMap,
    sourcePath: "/",
    sessionContext: ctx,
  });

  const fullModels = res.innerJson?.[0]?.[1] || [];
  console.log("Found", fullModels.length, "models in HTrJv");
  for (const m of fullModels) {
    const displayName = m[0];
    const details = m[1]?.[0] || [];
    const internalId = details[0];
    const resolutions = details[4];
    const field9 = details[9];
    const field14 = details[14];
    const alias = m[3];
    const aliasesArray = m[4];
    console.log("------------------------------------------");
    console.log("DisplayName:", displayName);
    console.log("InternalId:", internalId);
    console.log("Alias:", alias);
    console.log("AliasesArray:", aliasesArray);
    console.log("field9:", field9);
    console.log("field14:", field14);
    console.log("Supported aspect/res:", JSON.stringify(resolutions));
  }
}

run().catch(console.error);
