// Run on the combined Pages upload, not only on the freshly bundled app.
// Fingerprints identify known inputs; they are not a grant of rights.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const locks = new Set([
  // plan-viz 0.1.36 adds the strict physical plan parser (same MIT license).
  "0a0abee48ebd71cd5f592923bd9eb6ef31ea342f9cfb848101fff0b756e2bb99",
  // Workbox build tooling: glob 15.0.20 and path-scurry 4.1.8.
  "f5d3a91683384bedd57b5a07e48979abbc4680586e21b85a89be75e24c23c32b",
  // minimatch 11.0.31 and its glob helpers (ESLint and Workbox build tools).
  "68e705a616bdb8210a4475597fa98bcc91be35cb1b066f5173b88d386f06937a",
  "e487d3fb15847f6a77fd3a1329d6657d9d17f2cb97a96a8f40cdfce1891a90f1",
  "b5fc688d7bb60860ad563dbaa649b53825624341de87b8bf10aee826bd5d1891",
]);
const assets = new Map([
  [
    "e0cdd332ce039770e93ec44336b6db65f931940f42b0342aad35a06e7f991d29",
    "Assistant",
  ],
  [
    "81a9f280ce6a790f20ca8cd521183caa430f1f7fdc0752c36ef1cc6dc828ac57",
    "Assistant",
  ],
  [
    "76945f09225aae65bdbd204cb4ac40d4caa4ff67150e5074bab1a04d1b778fc3",
    "Assistant",
  ],
  [
    "bba47a7d1b185a4a2e0d265ec82aeac5dbc2dc9cb0f482a2ff57cbdfe4e5045d",
    "Assistant",
  ],
  ["d3ed41cd8d8530fff15cccbd4bb2d1759d8001985f4480db473687bf8eca961d", "pica@"],
  ["c523bb5dec3c3ae4118d4312d156db0e3f55192e367e82bbcdbd729af5c3e940", "pica@"],
  ["afda7e08349046612a019713c8f3baae52ee9d064c712919af020cd2634dddd6", "WOFF2"],
  [
    "c54655a2f222cfa654bd090207777c90b7ef0df3d87dd32fe0d15d144dbc72a2",
    "HarfBuzz",
  ],
  [
    "80260eee5795ee8072bb5821e203730c74dca3909938f5ac1128da67f96223df",
    "Zstandard",
  ],
  [
    "0edfb184bade72449ad9ab34f1f6048fec4b48f65a70ae9b28f14c4ef5ef9ece",
    "elkjs@0.9.3",
  ],
]);

const [site, ...previous] = process.argv.slice(2);
assert(site, "Expected a built site and optional previous checkout paths");
for (const dir of [".", ...previous]) {
  const lock = readFileSync(join(dir, "package-lock.json"));
  assert(
    locks.has(sha(lock)),
    `Review host dependencies in ${dir} before retention`,
  );
}

const html = readFileSync(join(site, "notices.html"), "utf8");
assert.match(html, /Copyright \(c\) 2025 Plan Visualizer/);
assert.match(readFileSync(join(site, "sw.js"), "utf8"), /"url":"notices\.html"/);
function check(bytes, name) {
  const credit = assets.get(sha(bytes));
  assert(credit, `Review new third-party asset in ${name}`);
  assert(html.includes(credit), `Missing ${credit} credit for ${name}`);
}
const directory = join(site, "assets");
for (const file of readdirSync(directory, { recursive: true })) {
  const path = join(directory, file);
  if (/\.(?:wasm|woff2?|ttf|otf)$/.test(file)) check(readFileSync(path), file);
  if (!file.endsWith(".js")) continue;
  const js = readFileSync(path, "utf8");
  if (file.includes("flowchart-elk") || js.includes("org.eclipse.elk")) {
    check(js, file);
    // The retained worker embeds several libraries. Its own EPL 2.0
    // text is not a substitute for EMF's separate EPL 1.0 terms.
    for (const credit of [
      "Copyright 2020 Google LLC",
      "Eclipse Public License - v 1.0",
      "emf-common-2.12.4-sources.jar",
      "emf-ecore-2.12.4-sources.jar",
      "org.eclipse.xtext.xbase.lib-2.28.0-sources.jar",
      "guava-gwt-31.1-jre-sources.jar",
      "gwt-user-2.10.0-sources.jar",
    ]) {
      assert(html.includes(credit), `Missing ELK worker credit: ${credit}`);
    }
  }
  for (const [encoded] of js.matchAll(/AGFzbQE[A-Za-z0-9+/=]+/g)) {
    check(Buffer.from(encoded, "base64"), file);
  }
}
