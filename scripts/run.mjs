import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const args = process.argv.slice(2),
  action = args[0] || "--demo";
const py = ".venv/bin/python";
const children = new Set();
function run(command, options) {
  const status = spawnSync(command, options, {
    stdio: "inherit",
  });
  if (status.error) throw status.error;
  if (status.status !== 0) process.exit(status.status || 1);
}
function serve(command, options) {
  // Forward one signal to each service even when the terminal signals the group.
  const child = spawn(command, options, { stdio: "inherit", detached: true });
  children.add(child);
  child.on("error", (e) => {
    console.error(e.message);
    stop(1);
  });
  child.on("exit", (code) => {
    children.delete(child);
    stop(code || 0);
  });
}
// After a pull the list of packages can be newer than the ones installed.
function installed(folder) {
  const made = `${folder}/node_modules/.package-lock.json`;
  return (
    existsSync(made) &&
    statSync(made).mtimeMs >= statSync(`${folder}/package-lock.json`).mtimeMs
  );
}
let exiting = false;
function stop(code) {
  if (exiting) return;
  exiting = true;
  process.exitCode = code;
  for (const child of children) child.kill("SIGINT");
  setTimeout(() => {
    for (const child of children) child.kill("SIGKILL");
  }, 4500).unref();
}
process.on("SIGTERM", () => stop(0));
process.on("SIGHUP", () => stop(0));
process.on("SIGINT", () => stop(0));
async function portFree(port, allowFallback = false) {
  return new Promise((ok, fail) => {
    const server = createServer();
    server.once("error", (error) => {
      if (allowFallback && error.code === "EADDRINUSE") {
        ok(portFree(0));
        return;
      }
      fail(
        new Error(
          "Cổng " +
            port +
            " đang được sử dụng. Kiểm tra dịch vụ tại http://127.0.0.1:" +
            port,
        ),
      );
    });
    server.listen(port, "127.0.0.1", () => {
      const available = server.address().port;
      server.close(() => ok(available));
    });
  });
}
mkdirSync(".cache", { recursive: true });
const setup = ["sync", "--inexact", "--frozen"];
if (action === "--test" || action === "--ui-test") setup.push("--group", "qa");
run("uv", setup);
// Measuring an algorithm does not need the web.
if (action === "--bench") {
  if (!existsSync("data/final")) run(process.execPath, ["scripts/data.mjs"]);
  run(py, ["-m", "core.bench", ...args.slice(1)]);
  process.exit(0);
}
if (!installed(".")) run("npm", ["ci", "--no-audit", "--no-fund"]);
if (action !== "--dev") run("npm", ["run", "build"]);
if (action === "--test") {
  run(".venv/bin/ruff", ["check", "core", "algorithms", "tests"]);
  const only = args.slice(1);
  // The phone app has its own packages. "npm run app" installs them.
  if (!only.length && existsSync("mobile/node_modules")) {
    if (!installed("mobile"))
      run("npm", ["--prefix", "mobile", "ci", "--no-audit", "--no-fund"]);
    run("npm", ["--prefix", "mobile", "run", "typecheck"]);
    run("npm", ["--prefix", "mobile", "test"]);
  }
  run(py, ["-m", "pytest", "-q", ...only]);
} else {
  if (!existsSync("data/final")) run(process.execPath, ["scripts/data.mjs"]);
  // Compile the solvers now, so the first marker does not wait for it.
  run(py, ["-c", "from core.jobs import prepare; prepare()"]);
  if (action === "--ui-test") {
    run(py, ["tests/browser.py", ...args.slice(1)]);
    process.exit(0);
  }
  const preferred = Number(process.env.PORT || 8786);
  if (action === "--dev" && preferred !== 8786)
    throw Error("Chế độ dev dùng cổng 8786.");
  const port = await portFree(
    preferred,
    action === "--demo" && !process.env.PORT,
  );
  if (action === "--dev") await portFree(5186);
  serve(py, [
    "-m",
    "uvicorn",
    "core.api:app",
    "--host",
    // HOST=0.0.0.0 lets a phone on the same Wi-Fi open the ticket.
    process.env.HOST || "127.0.0.1",
    "--port",
    String(port),
    "--no-access-log",
  ]);
  if (action === "--dev") serve("node_modules/.bin/vite", ["web"]);
  const url = "http://127.0.0.1:" + (action === "--dev" ? 5186 : port);
  for (let i = 0; i < 150 && !exiting; i++) {
    try {
      const r = await fetch(url + "/api/info", {
        signal: AbortSignal.timeout(1000),
      });
      if (r.ok && (await r.json()).name === "SeamNest") {
        console.log("\nSeamNest    " + url + "    Ctrl+C để dừng\n");
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
    if (i === 149) {
      console.error("SeamNest chưa sẵn sàng");
      stop(1);
    }
  }
}
