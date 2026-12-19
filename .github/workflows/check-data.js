// Validates every dataset: data/<name>.json must be valid JSON with
// - nodes: non-empty array of {name: non-empty string}
// - links: array of {source, target} where both are integer indices into nodes
// (js/main.js feeds links to d3.forceLink with the default id accessor,
//  i.e. d => d.index, so numeric indices are the expected format).
const fs = require("fs");
const path = require("path");

const dataDir = path.join(__dirname, "..", "..", "data");
const files = fs.existsSync(dataDir) ? fs.readdirSync(dataDir).filter((f) => f.endsWith(".json")) : [];

let failed = false;

if (!files.length) {
  console.error("FAIL: no data/*.json files found");
  process.exit(1);
}

for (const file of files) {
  const full = path.join(dataDir, file);
  let data;
  try {
    data = JSON.parse(fs.readFileSync(full, "utf8"));
  } catch (e) {
    console.error(`FAIL: ${file}: invalid JSON: ${e.message}`);
    failed = true;
    continue;
  }
  const { nodes, links } = data;
  const errors = [];
  if (!Array.isArray(nodes) || nodes.length === 0) errors.push("nodes must be a non-empty array");
  else if (nodes.some((n) => !n || typeof n.name !== "string" || !n.name)) errors.push("every node needs a non-empty string name");
  if (!Array.isArray(links)) errors.push("links must be an array");
  else if (nodes && Array.isArray(nodes)) {
    const bad = links.filter(
      (l) =>
        !l ||
        !Number.isInteger(l.source) ||
        !Number.isInteger(l.target) ||
        l.source < 0 ||
        l.target < 0 ||
        l.source >= nodes.length ||
        l.target >= nodes.length
    );
    if (bad.length) errors.push(`${bad.length} link(s) have source/target outside the node index range [0, ${nodes.length - 1}]`);
  }
  if (errors.length) {
    console.error(`FAIL: ${file}: ${errors.join("; ")}`);
    failed = true;
  } else {
    console.log(`OK: ${file}: ${nodes.length} nodes, ${links.length} links`);
  }
}

process.exit(failed ? 1 : 0);
