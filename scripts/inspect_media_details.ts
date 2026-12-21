import fs from "fs";
import path from "path";
import { fetchRealFlowSessionContext, executeRealFlowBatchRpc } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

async function inspectMediaDetails() {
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

  if (res.ok && Array.isArray(res.innerJson)) {
    const mediaList = res.innerJson[2];
    console.log(`Total media items: ${mediaList.length}`);
    if (mediaList.length > 0) {
      console.log("Full First Media Item:", JSON.stringify(mediaList[0], null, 2));
    }
    const workflows = res.innerJson[1];
    console.log(`Total workflows: ${workflows.length}`);
    if (workflows.length > 0) {
      console.log("Full First Workflow Item:", JSON.stringify(workflows[0], null, 2));
    }
  }
}

inspectMediaDetails().catch(console.error);
