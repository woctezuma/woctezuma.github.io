const circleWidth = 3;
const fontSizeHighlight = 2;
const fontSizeNormal = 0.8;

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
  const dataset = params.get("dataset") || "top100in2weeks";
  document.getElementById("dataset-selector").value = dataset;

  document.getElementById("dataset-selector").addEventListener("change", (e) => {
    const url = new URL(window.location);
    url.searchParams.set("dataset", e.target.value);
    window.location.href = url.toString();
  });

  document.getElementById("reset-zoom").addEventListener("click", () => {
    if (svg && zoomBehavior) {
      svg.transition().duration(500).call(zoomBehavior.transform, d3.zoomIdentity);
    }
  });

  document.getElementById("search").addEventListener("input", (e) => {
    filterNodes(e.target.value.toLowerCase());
  });

  window.addEventListener("resize", () => {
    if (svg) {
      svg.attr("width", width()).attr("height", height());
    }
  });

  loadDataset(dataset);
}

async function loadDataset(name) {
  document.getElementById("loading").style.display = "block";
  try {
    const response = await fetch(`data/${name}.json`);
    const data = await response.json();
    currentData = data;
    render(data);
  } catch (err) {
    document.getElementById("loading").textContent = "Failed to load data.";
    console.error(err);
  }
}

function render(data) {
  d3.select("svg").remove();
  document.getElementById("loading").style.display = "none";

  zoomBehavior = d3.zoom()
    .scaleExtent([1, 10])
    .on("zoom", (event) => {
      g.attr("transform", event.transform);
      scale = event.transform.k;
      svg.selectAll("text").attr("font-size", (fontSizeNormal / scale) + "em");
    });

  svg = d3.select("body")
    .append("svg")
    .attr("class", "stage")
    .attr("width", width())
    .attr("height", height());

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
        d3.select(this).select("circle")
          .transition().duration(250)
          .attr("r", circleWidth + 3)
          .attr("fill", palette.orange);
        d3.select(this).select("text")
          .transition().duration(250)
          .attr("font-size", (fontSizeHighlight / scale) + "em")
          .attr("x", 15)
          .attr("y", 5);
      }
    })
    .on("mouseout", function(event, d) {
      if (d.index > 0) {
        d3.select(this).select("circle")
          .transition().duration(250)
          .attr("r", circleWidth)
          .attr("fill", palette.pink);
        d3.select(this).select("text")
          .transition().duration(250)
          .attr("font-size", (fontSizeNormal / scale) + "em")
          .attr("x", 8)
          .attr("y", 4);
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
    .attr("fill", (d, i) => i > 0 ? palette.pink : palette.paleryellow);

  node.append("text")
    .text(d => d.name)
    .attr("x", circleWidth + 5)
    .attr("y", (d, i) => i > 0 ? circleWidth : 8)
    .attr("font-family", "Bree Serif")
    .attr("fill", palette.paleryellow)
    .attr("font-size", (fontSizeNormal / scale) + "em")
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

function filterNodes(query) {
  if (!node) return;
  const q = query.trim().toLowerCase();

  if (!q) {
    node.style("opacity", 1);
    link.style("opacity", 1);
    return;
  }

  const matchingNames = new Set(
    currentData.nodes
      .filter(n => n.name.toLowerCase().includes(q))
      .map(n => n.name)
  );

  node.each(function(d) {
    const isMatch = matchingNames.has(d.name);
    d3.select(this).select("circle")
      .attr("fill", isMatch ? palette.orange : (d.index > 0 ? palette.pink : palette.paleryellow));
  });

  node.style("opacity", d => matchingNames.has(d.name) ? 1 : 0.15);
  link.style("opacity", d => {
    const sName = typeof d.source === "object" ? d.source.name : currentData.nodes[d.source].name;
    const tName = typeof d.target === "object" ? d.target.name : currentData.nodes[d.target].name;
    return (matchingNames.has(sName) && matchingNames.has(tName)) ? 1 : 0.05;
  });
}

function applySearchFilter() {
  const query = document.getElementById("search").value;
  filterNodes(query);
}

init();
