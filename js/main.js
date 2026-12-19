const circleWidth = 3;
const fontSizeHighlight = 2;
const fontSizeNormal = 0.8;
const defaultDataset = "top100in2weeks";
const denseDatasetSize = 1000;
const denseLabelMinScale = 2;
const maxSearchResults = 20;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const zoomDuration = reduceMotion ? 0 : 500;
const hoverDuration = reduceMotion ? 0 : 250;

const palette = {
  lightgray: "#819090",
  gray: "#708284",
  mediumgray: "#536870",
  darkgray: "#475B62",
  darkblue: "#0A2933",
  darkerblue: "#042029",
  paleryellow: "#FCF4DC",
  paleyellow: "#EAE3CB",
  yellow: "#A57706",
  orange: "#BD3613",
  red: "#D11C24",
  pink: "#C61C6F",
  purple: "#595AB7",
  blue: "#2176C7",
  green: "#259286",
  yellowgreen: "#738A05"
};

let scale = 1;
let svg, g, link, node, simulation, zoomBehavior;
let currentData = null;

const width = () => window.innerWidth;
const height = () => window.innerHeight;

function init() {
  const params = new URLSearchParams(window.location.search);
  const selector = document.getElementById("dataset-selector");
  const requestedDataset = params.get("dataset") || defaultDataset;
  const availableDatasets = new Set(Array.from(selector.options).map((option) => option.value));
  const dataset = availableDatasets.has(requestedDataset) ? requestedDataset : defaultDataset;
  selector.value = dataset;

  selector.addEventListener("change", (e) => {
    const url = new URL(window.location);
    url.searchParams.set("dataset", e.target.value);
    window.location.href = url.toString();
  });

  document.getElementById("reset-zoom").addEventListener("click", () => {
    if (svg && zoomBehavior) {
      svg.interrupt().transition().duration(zoomDuration).call(zoomBehavior.transform, d3.zoomIdentity);
    }
  });

  const search = document.getElementById("search");
  search.addEventListener("input", (e) => {
    filterNodes(e.target.value);
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && e.target.value) {
      e.preventDefault();
      e.target.value = "";
      filterNodes("");
    }
  });

  window.addEventListener("resize", resizeViewer);

  if (dataset !== requestedDataset) {
    showLoadError("Unknown dataset.");
    return;
  }

  loadDataset(dataset);
}

function resizeViewer() {
  if (!svg || !g) return;
  const w = width();
  const h = height();
  svg.attr("width", w).attr("height", h);
  g.select("rect").attr("width", w).attr("height", h);
  if (simulation) {
    simulation.force("center", d3.forceCenter(w / 2, h / 2));
    simulation.alpha(0.3).restart();
  }
}

async function loadDataset(name) {
  const loading = document.getElementById("loading");
  loading.style.display = "block";
  loading.textContent = "Loading...";
  try {
    const response = await fetch(`data/${encodeURIComponent(name)}.json`);
    if (!response.ok) {
      throw new Error(`Dataset request failed with HTTP ${response.status}`);
    }
    const data = await response.json();
    if (!data || !Array.isArray(data.nodes) || data.nodes.length === 0 || !Array.isArray(data.links)) {
      throw new Error("Dataset must contain non-empty nodes and a links array");
    }
    currentData = data;
    render(data);
  } catch (err) {
    showLoadError("Failed to load data.");
    console.error(err);
  }
}

function showLoadError(message) {
  const loading = document.getElementById("loading");
  const link = document.createElement("a");
  link.href = "./";
  link.textContent = "Return to the default visualization";
  loading.replaceChildren(document.createTextNode(`${message} `), link);
  loading.style.display = "block";
}

function render(data) {
  d3.select("svg").remove();
  document.getElementById("loading").style.display = "none";

  zoomBehavior = d3.zoom()
    .scaleExtent([1, 10])
    .on("zoom", (event) => {
      g.attr("transform", event.transform);
      scale = event.transform.k;
      if (node) {
        node.select("text").attr("font-size", textFontSize);
        updateLabelVisibility();
      }
    });

  svg = d3.select("body")
    .append("svg")
    .attr("class", "stage")
    .attr("width", width())
    .attr("height", height())
    .attr("role", "img")
    .attr("aria-labelledby", "graph-title graph-description");

  const datasetName = document.getElementById("dataset-selector").selectedOptions[0].textContent;
  svg.append("title")
    .attr("id", "graph-title")
    .text("Similarity between Steam games");
  svg.append("desc")
    .attr("id", "graph-description")
    .text(`Interactive force-directed graph for ${datasetName}. Use the search results to center on a game.`);

  g = svg.append("g").call(zoomBehavior);

  g.append("rect")
    .attr("width", width())
    .attr("height", height())
    .style("fill", "none")
    .style("pointer-events", "all");

  simulation = d3.forceSimulation(data.nodes)
    // Links in data/*.json use numeric node indices, which the default
    // id accessor (d => d.index) resolves. Do not override .id() here.
    .force("link", d3.forceLink(data.links).distance(30))
    .force("charge", d3.forceManyBody().strength(-100))
    .force("center", d3.forceCenter(width() / 2, height() / 2))
    .force("collision", d3.forceCollide().radius(circleWidth + 2));

  link = g.selectAll(".link")
    .data(data.links)
    .enter().append("line")
    .attr("class", "link")
    .attr("stroke", "#CCC")
    .attr("fill", "none")
    .attr("vector-effect", "non-scaling-stroke");

  node = g.selectAll(".node")
    .data(data.nodes)
    .enter().append("g")
    .attr("class", "node")
    .on("mouseover", function(event, d) {
      if (d.index > 0) {
        d.hovered = true;
        const selection = d3.select(this);
        selection.select("circle")
          .transition().duration(hoverDuration)
          .attr("r", circleWidth + 3)
          .attr("fill", palette.orange);
        selection.select("text")
          .transition().duration(hoverDuration)
          .attr("font-size", textFontSize)
          .attr("x", textX)
          .attr("y", textY);
        updateLabelVisibility();
      }
    })
    .on("mouseout", function(event, d) {
      if (d.index > 0) {
        d.hovered = false;
        const selection = d3.select(this);
        selection.select("circle")
          .transition().duration(hoverDuration)
          .attr("r", circleWidth)
          .attr("fill", isSearchMatch(d) ? palette.orange : defaultNodeFill(d));
        selection.select("text")
          .transition().duration(hoverDuration)
          .attr("font-size", textFontSize)
          .attr("x", textX)
          .attr("y", textY);
        updateLabelVisibility();
      }
    })
    .call(d3.drag()
      .on("start", (event, d) => {
        if (!event.active) simulation.alphaTarget(0.3).restart();
        d.fx = d.x;
        d.fy = d.y;
      })
      .on("drag", (event, d) => {
        d.fx = event.x;
        d.fy = event.y;
      })
      .on("end", (event, d) => {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null;
        d.fy = null;
      }));

  node.append("circle")
    .attr("r", circleWidth)
    .attr("fill", defaultNodeFill);

  node.append("text")
    .text(d => d.name)
    .attr("x", textX)
    .attr("y", textY)
    .attr("font-family", "Bree Serif")
    .attr("fill", palette.paleryellow)
    .attr("font-size", textFontSize)
    .attr("text-anchor", (d, i) => i > 0 ? "start" : "end");

  simulation.on("tick", () => {
    node.attr("transform", d => `translate(${d.x},${d.y})`);
    link
      .attr("x1", d => d.source.x)
      .attr("y1", d => d.source.y)
      .attr("x2", d => d.target.x)
      .attr("y2", d => d.target.y);
  });

  applySearchFilter();
}

function defaultNodeFill(d) {
  return d.index > 0 ? palette.pink : palette.paleryellow;
}

function isSearchMatch(d) {
  const query = document.getElementById("search").value.trim().toLowerCase();
  return Boolean(query && d.name.toLowerCase().includes(query));
}

function textFontSize(d) {
  const size = d.hovered && d.index > 0 ? fontSizeHighlight : fontSizeNormal;
  return (size / scale) + "em";
}

function textX(d) {
  return d.hovered && d.index > 0 ? 15 : circleWidth + 5;
}

function textY(d) {
  if (d.hovered && d.index > 0) return 5;
  return d.index > 0 ? circleWidth : 8;
}

function updateLabelVisibility() {
  if (!node || !currentData) return;
  const query = document.getElementById("search").value.trim().toLowerCase();
  const isDense = currentData.nodes.length > denseDatasetSize;
  node.select("text").style("display", (d) => {
    const isMatch = Boolean(query && d.name.toLowerCase().includes(query));
    const visible = !isDense || scale >= denseLabelMinScale || d.index === 0 || d.hovered || isMatch;
    return visible ? null : "none";
  });
}

function filterNodes(query) {
  if (!node || !currentData) return;
  const q = query.trim().toLowerCase();
  const matchingIndices = new Set();

  if (q) {
    currentData.nodes.forEach((d, index) => {
      if (d.name.toLowerCase().includes(q)) matchingIndices.add(index);
    });
  }

  node.each(function(d) {
    const isMatch = matchingIndices.has(d.index);
    d3.select(this).select("circle")
      .attr("fill", isMatch ? palette.orange : defaultNodeFill(d));
  });

  node.style("opacity", d => !q || matchingIndices.has(d.index) ? 1 : 0.15);
  link.style("opacity", d => {
    if (!q) return 1;
    const sourceIndex = typeof d.source === "object" ? d.source.index : d.source;
    const targetIndex = typeof d.target === "object" ? d.target.index : d.target;
    return matchingIndices.has(sourceIndex) || matchingIndices.has(targetIndex) ? 1 : 0.05;
  });

  updateSearchResults(matchingIndices, q);
  updateLabelVisibility();
}

function updateSearchResults(matchingIndices, query) {
  const panel = document.getElementById("search-results");
  const summary = document.getElementById("search-summary");
  const list = document.getElementById("search-results-list");
  list.replaceChildren();

  if (!query) {
    panel.hidden = true;
    summary.textContent = "";
    return;
  }

  const indices = Array.from(matchingIndices);
  summary.textContent = indices.length === 0
    ? "No matching games."
    : `${indices.length} matching game${indices.length === 1 ? "" : "s"}.`;
  panel.hidden = false;

  indices.slice(0, maxSearchResults).forEach((index) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = currentData.nodes[index].name;
    button.addEventListener("click", () => focusNode(index));
    item.append(button);
    list.append(item);
  });

  if (indices.length > maxSearchResults) {
    const item = document.createElement("li");
    item.className = "search-more";
    item.textContent = `Showing the first ${maxSearchResults} matches. Refine your search to narrow the results.`;
    list.append(item);
  }
}

function focusNode(index) {
  const d = currentData.nodes[index];
  if (!d || !svg || !zoomBehavior) return;
  const targetScale = Math.max(scale, denseLabelMinScale);
  const transform = d3.zoomIdentity
    .translate(width() / 2, height() / 2)
    .scale(targetScale)
    .translate(-d.x, -d.y);
  svg.interrupt().transition().duration(zoomDuration).call(zoomBehavior.transform, transform);
}

function applySearchFilter() {
  const query = document.getElementById("search").value;
  filterNodes(query);
}

init();
