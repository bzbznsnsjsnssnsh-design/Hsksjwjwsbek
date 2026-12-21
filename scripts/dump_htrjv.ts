import fs from "fs";
import path from "path";
import { fetchRealFlowSessionContext, executeRealFlowBatchRpc } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

async function dump() {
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

  fs.writeFileSync("/tmp/htrjv_dump.json", JSON.stringify(res.innerJson, null, 2));
  console.log("Wrote /tmp/htrjv_dump.json successfully");
}

dump().catch(console.error);
