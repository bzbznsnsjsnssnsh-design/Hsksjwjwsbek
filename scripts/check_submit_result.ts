import fs from "fs";

// Let's inspect the exact captured outgoing RPCs from the test
console.log("Checking if screenshot was saved...");
if (fs.existsSync("/tmp/flow_after_submit.jpg")) {
  const stat = fs.statSync("/tmp/flow_after_submit.jpg");
  console.log("flow_after_submit.jpg size:", stat.size);
}
