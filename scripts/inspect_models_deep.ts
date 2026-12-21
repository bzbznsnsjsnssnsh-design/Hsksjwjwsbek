import fs from "fs";
import path from "path";
import { fetchRealFlowSessionContext, executeRealFlowBatchRpc } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

async function inspectModelsDeep() {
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

  const fullStr = JSON.stringify(res.innerJson);
  console.log("HTrJv full string length:", fullStr.length);
  
  // Find all strings in innerJson
  const strings: string[] = [];
  function recurse(val: any) {
    if (typeof val === "string") strings.push(val);
    else if (Array.isArray(val)) val.forEach(recurse);
    else if (val && typeof val === "object") Object.values(val).forEach(recurse);
  }
  recurse(res.innerJson);
  console.log("All strings in HTrJv:", strings);

  // Look for 36 in innerJson
  function findNumber(val: any, pathStr = ""): void {
    if (val === 36) console.log(`Found 36 at ${pathStr}`);
    if (Array.isArray(val)) {
      val.forEach((item, idx) => findNumber(item, `${pathStr}[${idx}]`));
    }
  }
  findNumber(res.innerJson);
}

inspectModelsDeep().catch(console.error);
