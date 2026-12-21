import fs from "fs";
import path from "path";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";
import { fetchRealFlowSessionContext, executeRealFlowBatchRpc } from "../server/googleFlowRpcClient.ts";

async function run() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const targetProjectId = "40fdd858-5175-4f67-971d-d25eaa381c10";
  const projectPath = `/project/${targetProjectId}`;
  const ctx = await fetchRealFlowSessionContext(parsed.cookiesMap, projectPath);

  const res = await executeRealFlowBatchRpc({
    rpcId: "Zzl0ze",
    payload: [`projects/${targetProjectId}`, null, null, null, [1]],
    cookiesMap: parsed.cookiesMap,
    sourcePath: projectPath,
    sessionContext: ctx,
    timeoutMs: 30000,
  });

  const mediaList = res.innerJson[2];
  const b52 = mediaList.find((m: any) => m[0].startsWith("b5258d9d"));
  const dd5 = mediaList.find((m: any) => m[0].startsWith("dd501906"));
  console.log("=== B5258D9D (Model 25, Aspect 2) ===");
  console.log(JSON.stringify(b52, null, 2));
  console.log("\n=== DD501906 (Model 36, Aspect 3) ===");
  console.log(JSON.stringify(dd5, null, 2));
}
run().catch(console.error);
