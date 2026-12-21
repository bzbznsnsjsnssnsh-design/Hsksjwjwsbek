import fetch from "node-fetch";

async function testParallelSlots() {
  console.log("Testing concurrent generation on duck_page_1 and duck_page_2...");
  const t0 = Date.now();

  const task1Promise = (async () => {
    const s1 = Date.now();
    console.log(`[Slot 1] Sending at +${s1 - t0}ms...`);
    try {
      const res = await fetch("http://127.0.0.1:8088/v1/images/generations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "A mystical cyan flame hovering over dark stone, manhwa art",
          slot_id: "duck_page_1",
          n: 1,
          response_format: "b64_json",
        }),
      });
      const e1 = Date.now();
      const json = await res.json();
      const hasImg = Boolean(json.data?.[0]?.b64_json);
      console.log(`[Slot 1] Finished at +${e1 - t0}ms (duration: ${e1 - s1}ms, success: ${hasImg})`);
      return { slotId: "duck_page_1", s1, e1, duration: e1 - s1, success: hasImg };
    } catch (err: any) {
      console.error("[Slot 1] Error:", err.message);
      return { slotId: "duck_page_1", s1, e1: Date.now(), error: err.message };
    }
  })();

  const task2Promise = (async () => {
    const s2 = Date.now();
    console.log(`[Slot 2] Sending at +${s2 - t0}ms...`);
    try {
      const res = await fetch("http://127.0.0.1:8088/v1/images/generations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "An ancient glowing gold crest carved on obsidian, manhwa art",
          slot_id: "duck_page_2",
          n: 1,
          response_format: "b64_json",
        }),
      });
      const e2 = Date.now();
      const json = await res.json();
      const hasImg = Boolean(json.data?.[0]?.b64_json);
      console.log(`[Slot 2] Finished at +${e2 - t0}ms (duration: ${e2 - s2}ms, success: ${hasImg})`);
      return { slotId: "duck_page_2", s2, e2, duration: e2 - s2, success: hasImg };
    } catch (err: any) {
      console.error("[Slot 2] Error:", err.message);
      return { slotId: "duck_page_2", s2, e2: Date.now(), error: err.message };
    }
  })();

  const [r1, r2] = await Promise.all([task1Promise, task2Promise]);
  console.log("Results:", JSON.stringify({ r1, r2 }, null, 2));

  // Check overlap
  const overlap = Math.min(r1.e1, r2.e2) - Math.max(r1.s1, r2.s2);
  console.log(`Measured overlap: ${overlap}ms`);
}

testParallelSlots().catch(console.error);
