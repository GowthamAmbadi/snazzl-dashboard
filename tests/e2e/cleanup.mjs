// Usage: node tests/e2e/cleanup.mjs [--audit-from <id>] [--since <ISO time>]
import { cleanup } from "./common.mjs";
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const auditFrom = arg("audit-from") ? Number(arg("audit-from")) : undefined;
console.log("Removed:", await cleanup({ auditFrom, since: arg("since") }));
