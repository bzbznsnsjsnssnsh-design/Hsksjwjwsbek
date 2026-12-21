import fs from "fs";
import path from "path";
import { fetchRealFlowSessionContext, executeRealFlowBatchRpc } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

async function inspectAllMedia() {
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
    console.log(`Found ${mediaList.length} media items:`);
    for (let i = 0; i < mediaList.length; i++) {
      const item = mediaList[i];
      const mediaId = item[0];
      const details = item[6] || [];
      const meta = details[0] || [];
      const prompt = meta[7] || "No prompt";
      const modelNum = meta[8];
      const aspectEnum = meta[14];
      const dims = details[2] || [];
      console.log(`[${i+1}] ID: ${mediaId.slice(0, 8)}... | ModelNum: ${modelNum} | AspectEnum: ${aspectEnum} | Dims: ${dims[0]}x${dims[1]} | Prompt: "${String(prompt).slice(0, 40)}"`);
    }
  }
}

inspectAllMedia().catch(console.error);
