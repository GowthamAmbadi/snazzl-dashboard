// Runs Vitest from a normalised working directory. On Windows a lower-case drive letter
// (c:\ instead of C:\, common in VS Code terminals) makes Vitest load its runner twice.
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const cwd = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());
const vitest = join(cwd, "node_modules", "vitest", "vitest.mjs");
const r = spawnSync(process.execPath, [vitest, "run", ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(r.status ?? 1);
