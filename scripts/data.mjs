// Fetch the public data of the final round at a fixed version into data/final.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = "https://github.com/miqua2308/dataset-FinalHackathon.git";
const version = "988dae4";
const folder = fileURLToPath(new URL("../data/final", import.meta.url));
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

if (!existsSync(folder)) git("clone", "--quiet", source, folder);
const found = git("-C", folder, "rev-parse", "HEAD");
if (!found.startsWith(version))
  throw Error("data/final đang ở phiên bản " + found.slice(0, 7) + ", cần " + version + ".");
console.log("Đã có dữ liệu chung kết · " + version);
