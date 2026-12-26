import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const args = process.argv.slice(2),
  action = args[0] || "--demo";
// The CLI takes this start-up time off the 120 s limit, including a first build.
if (action === "--solve")
  process.env.SEAMNEST_STARTED = String(Date.now() / 1000 - process.uptime());
// Windows keeps the programs of a virtual environment in another folder.
const win = process.platform === "win32";
const tool = (name) => (win ? `.venv/Scripts/${name}.exe` : `.venv/bin/${name}`);
const py = tool("python"),
  exe = ".cache/nest";
// Read and print Vietnamese text as UTF-8 whatever the code page of the console is.
process.env.PYTHONUTF8 = "1";
const children = new Set();
function run(command, options) {
  const status = spawnSync(command, options, {
    stdio: "inherit",
  });
  if (status.error) throw status.error;
  if (status.status !== 0) process.exit(status.status || 1);
}
function npm(...options) {
  // Node cannot start npm.cmd directly on Windows. npm tells where its script is.
  const script = process.env.npm_execpath;
  if (script) run(process.execPath, [script, ...options]);
  else if (!win) run("npm", options);
  else throw Error("Trên Windows hãy chạy qua npm, ví dụ npm start.");
}
function serve(command, options) {
  // Forward one signal to each service even when the terminal signals the group.
  // On Windows a detached child would open a console window of its own.
  const child = spawn(command, options, { stdio: "inherit", detached: !win });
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
if (!existsSync(py) || action !== "--solve") run("uv", setup);
// The comparison of the members' algorithms needs neither the web nor the old engine.
if (action === "--bench") {
  if (!existsSync("data/final")) run(process.execPath, ["scripts/data.mjs"]);
  run(py, ["-m", "core.bench", ...args.slice(1)]);
  process.exit(0);
}
// Only the qualifying round's command line and its tests use this older engine.
if (
  ["--solve", "--test"].includes(action) &&
  (!existsSync(exe) ||
    [
      "engine/nest.cpp",
      "engine/compact.hpp",
      "engine/separate.hpp",
      "engine/ranked.hpp",
      "engine/relocate.hpp",
      "engine/columns.hpp",
      "engine/alns.hpp",
      "engine/weave.hpp",
      "engine/place.hpp",
      "engine/laneplan.hpp",
      "engine/ties.hpp",
      "engine/tune.hpp",
      "engine/patch.hpp",
      "engine/polish.hpp",
      "engine/bands.hpp",
      "engine/lanes.hpp",
    ].some((source) => statSync(exe).mtimeMs < statSync(source).mtimeMs))
) {
  // The compiler insists on .exe on Windows, the solver is started without it.
  const tmp = exe + "-" + process.pid + (win ? ".exe" : "");
  const flags = ["-std=c++17", "-O3", "-ffast-math", "-Wall", "-Wextra"];
  if (win) flags.push("-static");
  const files = ["engine/nest.cpp", "-o", tmp];
  // The solver runs on the machine that compiles it, so use all of its instructions.
  // Compilers without this option get the plain build.
  const native = spawnSync("c++", [...flags, "-march=native", ...files], {
    stdio: "ignore",
  });
  if (native.status !== 0) run("c++", [...flags, ...files]);
  renameSync(tmp, exe);
}
if (action === "--solve") {
  run(py, ["-m", "engine.cli", ...args.slice(1)]);
} else {
  if (!existsSync("node_modules/.bin/vite"))
    npm("ci", "--no-audit", "--no-fund");
  if (action !== "--dev") npm("run", "build");
  if (action === "--test") {
    run(tool("ruff"), ["check", "core", "algorithms", "engine", "tests"]);
    // test_lanes covers the old free-rotation engine and takes over a minute.
    const only = args.slice(1);
    // The phone app has its own packages. "npm run app" installs them.
    if (!only.length && existsSync("mobile/node_modules")) {
      npm("--prefix", "mobile", "run", "typecheck");
      npm("--prefix", "mobile", "test");
    }
    run(py, [
      "-m",
      "pytest",
      "-q",
      ...(only.length ? only : ["--ignore=tests/test_lanes.py"]),
    ]);
  } else {
    if (!existsSync("data/final")) run(process.execPath, ["scripts/data.mjs"]);
    // Compile the solvers now, so the first marker does not wait for it.
    run(py, ["-c", "from core.start import build; build()"]);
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
    if (action === "--dev") serve(process.execPath, ["node_modules/vite/bin/vite.js", "web"]);
    const url = "http://127.0.0.1:" + (action === "--dev" ? 5186 : port);
    for (let i = 0; i < 150 && !exiting; i++) {
      try {
        const r = await fetch(url + "/api/info", {
          signal: AbortSignal.timeout(1000),
        });
        if (r.ok && (await r.json()).name === "ShipCODE") {
          console.log("\nShipCODE    " + url + "    Ctrl+C để dừng\n");
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
      if (i === 149) {
        console.error("ShipCODE chưa sẵn sàng");
        stop(1);
      }
    }
  }
}
