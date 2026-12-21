import axios from "axios";
import fs from "fs";

async function searchBundle() {
  const url = "https://www.gstatic.com/_/mss/boq-labs-ai-sandbox/_/js/k=boq-labs-ai-sandbox.AiSandboxAngularFrontend.en.FubG0ve4q3I.2018.O/d=1/excm=_b/ed=1/dg=0/br=1/wt=2/ujg=1/rs=APwUF7w3Tl9CdghdqpxXh6vw_7f8KEIbLQ/ee=Pjplud:PoEs9b;QGR0gd:Mlhmy;ScI3Yc:e7Hzgb;YIZmRd:A1yn5d;cEt90b:ws9Tlc;dowIGb:ebZ3mb/dti=1/m=_b";
  console.log("Fetching bundle...");
  const res = await axios.get(url);
  const code = res.data;
  console.log("Bundle size:", code.length);

  const keywords = [
    "GEM_PIX_2",
    "HARBOR_SEAL",
    "BELUGA",
    "beluga_display",
    "ogiZ0b",
    "HTrJv",
    "aspectRatio",
    "aspect_ratio",
    "BatchGenerateImages",
    "FlowAgentService",
    "SubmitAgentRun",
    "flow-prompt-box-settings",
    "modelId",
    "model_id",
  ];

  for (const kw of keywords) {
    let idx = 0;
    let count = 0;
    const matches: string[] = [];
    while ((idx = code.indexOf(kw, idx)) !== -1) {
      count++;
      const snippet = code.slice(Math.max(0, idx - 100), Math.min(code.length, idx + 150));
      matches.push(snippet.replace(/\n/g, " "));
      idx += kw.length;
      if (matches.length >= 5) break;
    }
    console.log(`\nKeyword "${kw}": found ${count} occurrences`);
    matches.forEach((m, i) => console.log(`  [${i+1}] ${m}`));
  }
}

searchBundle().catch(console.error);
