#!/bin/sh
# Only use a trusted, locally built query-engine package. Never stage in public/.
set -eu
[ "$#" -eq 2 ] || { echo "Usage: npm run stage:query -- path/to/plan-query-engine.tgz SHA256" >&2; exit 1; }
node --input-type=module - "$1" "$2" <<'JS'
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { loadQueryAssets } from "./tools/query-preview.ts";
const { declarations, files, version } = loadQueryAssets(...process.argv.slice(2));
const dir = "build/query-engine";
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
for (const [name, bytes] of [...declarations, ...files])
  writeFileSync(`${dir}/${name}`, bytes, { flag: "wx" });
console.log(`Checking plan-query-engine@${version}`);
JS
tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution bundler \
  --types vite/client --skipLibCheck src/vite-env.d.ts tools/query-contract.ts
