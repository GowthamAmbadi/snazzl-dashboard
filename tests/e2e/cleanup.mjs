// Usage: node tests/e2e/cleanup.mjs [--audit-from <id>]
import { cleanup } from "./common.mjs";
const i = process.argv.indexOf("--audit-from");
const auditFrom = i > 0 ? Number(process.argv[i + 1]) : undefined;
console.log("Removed:", await cleanup({ auditFrom }));
