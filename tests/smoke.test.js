const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const expectedTests = [
  "accessible default dataset",
  "search and incident links",
  "dense labels and zoom controls",
  "invalid dataset error",
  "mobile resize and recentering"
];

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];
  const directories = (process.env.PATH || "").split(path.delimiter);
  for (const name of names) {
    for (const directory of directories) {
      const candidate = path.join(directory, name);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch {}
    }
  }
  return null;
}

async function startServer() {
  let releaseGate;
  const gate = new Promise((resolve) => {
    releaseGate = resolve;
  });
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      response.writeHead(400);
      response.end("Bad request");
      return;
    }
    if (pathname === "/tests/fixtures/load-gate") {
      gate.then(() => {
        response.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "no-store" });
        response.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>');
      });
      return;
    }
    if (pathname === "/tests/fixtures/release") {
      releaseGate();
      response.writeHead(204, { "Cache-Control": "no-store" });
      response.end();
      return;
    }
    if (pathname === "/") pathname = "/index.html";
    const filePath = path.resolve(root, `.${pathname}`);
    if (!filePath.startsWith(`${root}${path.sep}`)) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }
    fs.readFile(filePath, (error, content) => {
      if (error) {
        response.writeHead(404);
        response.end("Not found");
        return;
      }
      response.writeHead(200, {
        "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
        "Cache-Control": "no-store"
      });
      response.end(content);
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

async function runChrome(chromeBin, origin, profile) {
  const args = [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--run-all-compositor-stages-before-draw",
    `--user-data-dir=${profile}`,
    "--window-size=1000,700",
    "--dump-dom",
    `${origin}/tests/fixtures/smoke.html`
  ];

  return new Promise((resolve, reject) => {
    const child = spawn(chromeBin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Chrome smoke tests timed out"));
    }, 180000);

    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("close", (code, signal) => {
      clearTimeout(timeout);
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`Chrome exited with code ${code} and signal ${signal}:\n${stderr}`));
      }
    });
  });
}

const chromeBin = findChrome();

test("headless browser smoke tests", {
  skip: chromeBin ? false : "Chrome or Chromium is not installed; set CHROME_BIN to run them",
  timeout: 240000
}, async () => {
  const { server, origin } = await startServer();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "steam-viewer-chrome-"));
  try {
    const { stdout, stderr } = await runChrome(chromeBin, origin, profile);
    const match = stdout.match(/<pre id="results">([A-Za-z0-9+/=]+)<\/pre>/);
    assert.ok(match, `No browser results found.\nstdout:\n${stdout.slice(-4000)}\nstderr:\n${stderr.slice(-4000)}`);
    const payload = JSON.parse(Buffer.from(match[1], "base64").toString("utf8"));
    assert.deepEqual(payload.results.map((result) => result.name), expectedTests);
    assert.deepEqual(payload.failures, [], JSON.stringify(payload.failures, null, 2));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
