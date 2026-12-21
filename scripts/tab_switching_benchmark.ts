import fetch from "node-fetch";

const BASE_URL = "http://127.0.0.1:3000";

async function runTabBenchmark() {
  console.log("=== RUNNING TAB SWITCHING & RECOVERY BENCHMARK ===");
  const statusRes = await fetch(`${BASE_URL}/api/proactive/status`);
  const statusData: any = await statusRes.json();
  const tabs = statusData.tabs || [];
  console.log(`Available tabs (${tabs.length}):`, tabs.map((t: any) => ({ id: t.id, title: t.title, url: t.url })));

  if (tabs.length < 2) {
    console.log("Creating second tab for benchmark...");
    await fetch(`${BASE_URL}/api/proactive/tabs/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://aistudio.google.com/apps/bundled/proactive_co_creator" }),
    });
  }

  const freshStatus = await (await fetch(`${BASE_URL}/api/proactive/status`)).json() as any;
  const currentTabs = freshStatus.tabs || [];
  const tabA = currentTabs[0].id;
  const tabB = currentTabs[1].id;

  const switches: Array<{ iteration: number; from: string; to: string; latencyMs: number; success: boolean }> = [];

  for (let i = 1; i <= 6; i++) {
    const fromTab = i % 2 === 1 ? tabA : tabB;
    const toTab = i % 2 === 1 ? tabB : tabA;
    const start = Date.now();
    const res = await fetch(`${BASE_URL}/api/proactive/tabs/switch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tabId: toTab }),
    });
    const data: any = await res.json();
    const latency = Date.now() - start;
    switches.push({ iteration: i, from: fromTab, to: toTab, latencyMs: latency, success: Boolean(data?.success) });
    console.log(`Switch #${i}: ${fromTab} -> ${toTab} | Latency: ${latency}ms | Success: ${data?.success}`);
    // Brief 150ms pause between rapid switches
    await new Promise((r) => setTimeout(r, 150));
  }

  // Test navigation under load on tabB
  console.log("\nTesting navigation under load...");
  const navStart = Date.now();
  const navRes = await fetch(`${BASE_URL}/api/proactive/tabs/navigate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tabId: tabB, url: "https://accounts.google.com/" }),
  });
  const navData: any = await navRes.json();
  const navLatency = Date.now() - navStart;
  console.log(`Navigation under load: Latency: ${navLatency}ms | Success: ${navData?.success}`);

  // Test tab reload
  console.log("\nTesting tab reload...");
  const reloadStart = Date.now();
  const reloadRes = await fetch(`${BASE_URL}/api/proactive/tabs/reload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tabId: tabB }),
  });
  const reloadData: any = await reloadRes.json();
  const reloadLatency = Date.now() - reloadStart;
  console.log(`Reload: Latency: ${reloadLatency}ms | Success: ${reloadData?.success}`);

  // Test closing secondary tab and verifying primary safety
  console.log("\nTesting tab close...");
  const closeStart = Date.now();
  const closeRes = await fetch(`${BASE_URL}/api/proactive/tabs/close`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tabId: tabB }),
  });
  const closeData: any = await closeRes.json();
  const closeLatency = Date.now() - closeStart;
  console.log(`Close: Latency: ${closeLatency}ms | Success: ${closeData?.success}`);

  // Verify primary tab cannot be closed
  const tryClosePrimary = await fetch(`${BASE_URL}/api/proactive/tabs/close`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tabId: tabA }),
  });
  const primaryCloseData: any = await tryClosePrimary.json();
  console.log(`Attempt close primary (should fail): Success: ${primaryCloseData?.success} | Error: ${primaryCloseData?.error}`);

  const latencies = switches.map((s) => s.latencyMs);
  const avg = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
  const min = Math.min(...latencies);
  const max = Math.max(...latencies);

  const benchmarkResult = {
    switches,
    stats: {
      totalSwitches: switches.length,
      avgLatencyMs: avg,
      minLatencyMs: min,
      maxLatencyMs: max,
      navUnderLoadMs: navLatency,
      reloadLatencyMs: reloadLatency,
      closeLatencyMs: closeLatency,
      primaryTabProtectionActive: !primaryCloseData?.success,
    },
  };

  console.log("\n=== FINAL BENCHMARK METRICS ===");
  console.log(JSON.stringify(benchmarkResult, null, 2));
}

runTabBenchmark().catch((err) => {
  console.error(err);
  process.exit(1);
});
