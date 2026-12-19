const results = [];
const status = document.getElementById("status");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function equal(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function sleep(duration) {
  return new Promise((resolve) => setTimeout(resolve, duration));
}

async function waitFor(callback, message, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = callback();
    if (value) return value;
    await sleep(50);
  }
  throw new Error(message);
}

async function createViewer(path, viewport = { width: 1000, height: 700 }) {
  const iframe = document.createElement("iframe");
  iframe.style.width = `${viewport.width}px`;
  iframe.style.height = `${viewport.height}px`;
  iframe.style.border = "0";
  iframe.style.display = "block";
  document.body.append(iframe);
  const loaded = new Promise((resolve, reject) => {
    iframe.addEventListener("load", resolve, { once: true });
    iframe.addEventListener("error", () => reject(new Error(`Failed to load ${path}`)), { once: true });
  });
  iframe.src = path;
  await loaded;
  assert(iframe.contentWindow && iframe.contentDocument, `No document available for ${path}`);
  return { iframe, win: iframe.contentWindow, doc: iframe.contentDocument };
}

async function waitForGraph(viewer, expectedNodes) {
  await waitFor(() => {
    const nodes = viewer.doc.querySelectorAll("svg.stage .node");
    if (nodes.length === expectedNodes) return nodes;
    const loading = viewer.doc.getElementById("loading");
    if (loading && /Failed|Unknown/.test(loading.textContent)) {
      throw new Error(`Viewer reported an error: ${loading.textContent}`);
    }
    return null;
  }, `Graph with ${expectedNodes} nodes did not render`);
}

function cleanupViewers() {
  document.querySelectorAll("iframe").forEach((iframe) => {
    try {
      iframe.contentWindow.eval("if (typeof simulation !== 'undefined' && simulation) simulation.stop();");
    } catch {}
    iframe.remove();
  });
}

async function runTest(name, callback) {
  status.textContent = `Running ${name}`;
  try {
    await callback();
    results.push({ name, passed: true });
  } catch (error) {
    results.push({ name, passed: false, details: error.stack || String(error) });
  } finally {
    cleanupViewers();
  }
}

function setSearch(viewer, value) {
  const input = viewer.doc.getElementById("search");
  input.value = value;
  input.dispatchEvent(new viewer.win.Event("input", { bubbles: true }));
}

async function finish() {
  const payload = {
    results,
    failures: results.filter((result) => !result.passed)
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  const output = document.createElement("pre");
  output.id = "results";
  output.textContent = btoa(binary);
  document.body.append(output);
  status.textContent = "Finished";
  await fetch("/tests/fixtures/release");
}

async function run() {
  await runTest("accessible default dataset", async () => {
    const viewer = await createViewer("/index.html?dataset=top100in2weeks");
    await waitForGraph(viewer, 573);
    const { doc } = viewer;
    assert(doc.querySelector('label[for="dataset-selector"]'), "Dataset selector has no label");
    assert(doc.querySelector('label[for="search"]'), "Search input has no label");
    const svg = doc.querySelector("svg.stage");
    equal(svg.getAttribute("role"), "img", "SVG role");
    assert(doc.getElementById("graph-title").textContent.length > 0, "SVG title is empty");
    assert(doc.getElementById("graph-description").textContent.length > 0, "SVG description is empty");
    equal(doc.getElementById("loading").style.display, "none", "Loading indicator should be hidden");
    const hiddenLabels = Array.from(doc.querySelectorAll(".node text"))
      .filter((text) => text.style.display === "none");
    equal(hiddenLabels.length, 0, "Small dataset labels should be visible");
  });

  await runTest("search and incident links", async () => {
    const viewer = await createViewer("/index.html?dataset=top100in2weeks");
    await waitForGraph(viewer, 573);
    const { doc } = viewer;
    const response = await fetch("/data/top100in2weeks.json");
    const data = await response.json();
    let query;
    let matching;
    let hasIncidentLink = false;

    for (const candidate of data.nodes) {
      const candidateQuery = candidate.name;
      const candidateMatching = new Set();
      data.nodes.forEach((d, index) => {
        if (d.name.toLowerCase().includes(candidateQuery.toLowerCase())) candidateMatching.add(index);
      });
      hasIncidentLink = data.links.some((d) =>
        candidateMatching.has(d.source) !== candidateMatching.has(d.target)
      );
      if (hasIncidentLink && candidateMatching.size < data.nodes.length) {
        query = candidateQuery;
        matching = candidateMatching;
        break;
      }
    }

    assert(query && matching, "Could not find a search with an incident link");
    setSearch(viewer, query);

    const nodeElements = Array.from(doc.querySelectorAll(".node"));
    const actualMatching = new Set(nodeElements
      .filter((element) => element.style.opacity === "1")
      .map((element) => element.__data__.index));
    equal(actualMatching.size, matching.size, "Matching node count");
    matching.forEach((index) => assert(actualMatching.has(index), `Node ${index} should match`));
    equal(doc.getElementById("search-results").hidden, false, "Search results should be visible");
    equal(
      doc.querySelectorAll("#search-results-list button").length,
      Math.min(matching.size, 20),
      "Search result button count"
    );

    let verifiedIncidentLink = false;
    doc.querySelectorAll(".link").forEach((element) => {
      const d = element.__data__;
      const sourceIndex = typeof d.source === "object" ? d.source.index : d.source;
      const targetIndex = typeof d.target === "object" ? d.target.index : d.target;
      const sourceMatches = matching.has(sourceIndex);
      const targetMatches = matching.has(targetIndex);
      const expectedOpacity = sourceMatches || targetMatches ? "1" : "0.05";
      equal(element.style.opacity, expectedOpacity, `Link ${sourceIndex}-${targetIndex} opacity`);
      if (sourceMatches !== targetMatches) {
        verifiedIncidentLink = true;
        equal(element.style.opacity, "1", "An incident link should remain visible");
      }
    });
    assert(verifiedIncidentLink, "No incident link was verified");

    setSearch(viewer, "");
    equal(doc.getElementById("search-results").hidden, true, "Search results should be hidden after clearing");
    nodeElements.forEach((element) => equal(element.style.opacity, "1", "Cleared node opacity"));
    doc.querySelectorAll(".link").forEach((element) => equal(element.style.opacity, "1", "Cleared link opacity"));
    const orangeNodes = Array.from(doc.querySelectorAll(".node circle"))
      .filter((circle) => circle.getAttribute("fill") === "#BD3613");
    equal(orangeNodes.length, 0, "Clearing search should restore node colors");

    setSearch(viewer, query);
    const input = doc.getElementById("search");
    input.dispatchEvent(new viewer.win.KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true
    }));
    equal(input.value, "", "Escape should clear search");
    equal(doc.getElementById("search-results").hidden, true, "Escape should hide search results");
  });

  await runTest("dense labels and zoom controls", async () => {
    const viewer = await createViewer("/index.html?dataset=top1000owned");
    await waitForGraph(viewer, 4224);
    const { doc } = viewer;
    const svg = doc.querySelector("svg.stage");
    const texts = Array.from(doc.querySelectorAll(".node text"));
    const initiallyHidden = texts.filter((text) => text.style.display === "none");
    assert(initiallyHidden.length > 0, "Dense dataset should hide some labels");
    assert(initiallyHidden.length < texts.length, "Dense dataset should show some labels");
    assert(doc.querySelector(".node text").style.display !== "none", "Center label should remain visible");

    const targetName = doc.querySelectorAll(".node")[1].__data__.name;
    setSearch(viewer, targetName);
    const targetText = doc.querySelectorAll(".node")[1].querySelector("text");
    assert(targetText.style.display !== "none", "A search match label should be visible");
    const firstResult = doc.querySelector("#search-results-list button");
    assert(firstResult, "A keyboard-focusable search result should exist");
    equal(firstResult.type, "button", "Search result should be a button");
    firstResult.click();
    await waitFor(() => svg.__zoom && svg.__zoom.k >= 2, "Search result did not center and zoom");
    const hiddenAtZoom = texts.filter((text) => text.style.display === "none");
    equal(hiddenAtZoom.length, 0, "Labels should be visible at the detailed zoom level");

    setSearch(viewer, "");
    doc.getElementById("reset-zoom").click();
    await waitFor(
      () => svg.__zoom &&
        Math.abs(svg.__zoom.k - 1) < 1e-6 &&
        Math.abs(svg.__zoom.x) < 1e-6 &&
        Math.abs(svg.__zoom.y) < 1e-6,
      "Reset zoom did not restore the identity transform"
    ).catch((error) => {
      throw new Error(`${error.message}; final transform: ${JSON.stringify(svg.__zoom)}`);
    });
    const hiddenAfterReset = texts.filter((text) => text.style.display === "none");
    assert(hiddenAfterReset.length > 0, "Dense labels should be hidden again after reset");
  });

  await runTest("invalid dataset error", async () => {
    const viewer = await createViewer("/index.html?dataset=not-a-dataset");
    const { doc } = viewer;
    await waitFor(
      () => doc.getElementById("loading").textContent.includes("Unknown dataset."),
      "Invalid dataset error was not shown"
    );
    assert(!doc.querySelector("svg.stage"), "Invalid dataset should not render a graph");
    equal(doc.getElementById("dataset-selector").value, "top100in2weeks", "Default selector value");
    const link = doc.querySelector("#loading a");
    assert(link, "Error should include a link to the default visualization");
    equal(link.getAttribute("href"), "./", "Default visualization link");
    equal(doc.getElementById("loading").getAttribute("role"), "status", "Loading status role");
  });

  await runTest("mobile resize and recentering", async () => {
    const viewer = await createViewer("/index.html?dataset=top100in2weeks", { width: 500, height: 700 });
    await waitForGraph(viewer, 573);
    const { doc, win, iframe } = viewer;
    equal(win.eval("simulation.force('center').x()"), 250, "Initial horizontal center");
    equal(win.eval("simulation.force('center').y()"), 350, "Initial vertical center");

    iframe.style.width = "360px";
    iframe.style.height = "640px";
    win.dispatchEvent(new win.Event("resize"));
    const svg = doc.querySelector("svg.stage");
    await waitFor(
      () => svg.getAttribute("width") === "360" && svg.getAttribute("height") === "640",
      "SVG did not resize"
    );
    const background = doc.querySelector("svg.stage g rect");
    equal(background.getAttribute("width"), "360", "Background width");
    equal(background.getAttribute("height"), "640", "Background height");
    equal(win.eval("simulation.force('center').x()"), 180, "Resized horizontal center");
    equal(win.eval("simulation.force('center').y()"), 320, "Resized vertical center");
    equal(win.getComputedStyle(doc.getElementById("controls")).flexWrap, "wrap", "Controls should wrap");
    assert(win.matchMedia("(max-width: 640px)").matches, "Mobile media query should match");

    setSearch(viewer, "Counter-Strike");
    equal(doc.getElementById("search-results").hidden, false, "Mobile search results should be visible");
    equal(win.getComputedStyle(doc.getElementById("search-results")).left, "10px", "Mobile results left offset");
  });

  await finish();
}

run().catch(async (error) => {
  results.push({ name: "test harness", passed: false, details: error.stack || String(error) });
  await finish();
});
