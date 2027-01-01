// Private, loopback review only. No candidate inputs reach the Pages builder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { build } from "vite";
import {
  lessonEngine,
  browserTestMode,
  stageRelease,
} from "./query-release.ts";
import {
  customPlansPlugin,
  readCustomPlans,
  stageCustomPlans,
  verifyCustomPlans,
} from "./custom-plans-release.ts";
import { loadQueryAssets } from "./query-preview.ts";
import {
  approvedSimulator,
  lessonPlugin,
  prepareSimulator,
  stageSimulator,
  verifySimulator,
} from "./simulator-release.ts";
import {
  fullPlansPlugin,
  prepareFullPlans,
  stageFullPlans,
  verifyFullPlans,
} from "./full-plans-release.ts";

const [action, archive, planViz, bundle, ...args] = process.argv.slice(2);
assert(
  (action === "build" || action === "test") && archive && planViz && bundle,
  "Usage: node tools/review-custom-plans.ts build|test <query.tgz> <plan-viz.tgz> <custom bundle> [test options]",
);
for (const key of [
  "LOCAL_QUERY_ENGINE",
  "LOCAL_SIMULATOR",
  "QUERY_ALPHA_PREVIEW",
  "QUERY_CANDIDATE_REVIEW",
  "FULL_PLANS_REVIEW",
  "SIMULATOR_REVIEW",
]) {
  assert(!(key in process.env), `Unset ${key} before private review`);
}
process.env.GITHUB_PAGES = "true";
const site = "build/custom-plans-review/v2";
const digest =
  "12f892662ac0baf0e42a1f7efe8aed2430ada2c35a03f12d11800f35317e5e81";
const { files, path, declarations } = loadQueryAssets(archive, digest);
const release = {
  active: digest,
  previous: [],
  runtimes: new Map([[digest, files]]),
};

function checkedBytes(file: string, sha: string) {
  const bytes = readFileSync(file);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), sha, file);
  return bytes;
}

// Stage only the exact reviewed npm archive. Its dependencies are already
// locked by the host; don't modify the normal install or run package scripts.
const vizBytes = checkedBytes(
  planViz,
  "71e6c9fa715da6182eb0654841b32bfb46f5956a0037db12f6b8b358c9ad6daa",
);
const vizRoot = resolve("build/custom-plans-review/node_modules/plan-viz");
mkdirSync(vizRoot, { recursive: true });
execFileSync("tar", ["-xzf", "-", "-C", vizRoot, "--strip-components=1"], {
  input: vizBytes,
});
const viz = createRequire(join(vizRoot, "package.json"));
assert.equal(
  viz.resolve("plan-viz/package.json"),
  join(vizRoot, "package.json"),
);
assert.equal(viz("plan-viz/package.json").version, "0.1.36-parser.0");

const revision = "d750e5e18af3276876f758b7f824f7fe5bc28663";
const inventory =
  "f2bbd48f46ad8e1cbe744b9a6aa82e0b9dc550b28f26440503cceb0f55728843";
const active = await readCustomPlans({ revision, inventory }, async (name) =>
  readFileSync(join(bundle, name)),
);
const custom = { active, retained: [] };
// Retain the checked bundle and declarations outside the review site.
if (action === "build") {
  const snapshot = join("build/custom-plans-review", inventory);
  mkdirSync(snapshot, { recursive: true });
  for (const [name, source] of active.files)
    writeFileSync(join(snapshot, name), source);
  for (const [name, source] of declarations)
    writeFileSync(join(snapshot, name), source);
}

// The curated evidence was generated with the published engine. Verify its
// provenance separately, then rerun all four plans with the experimental WASM.
const [simulator, plans] = await Promise.all([
  prepareSimulator({ active: approvedSimulator().active, retained: [] }),
  prepareFullPlans(lessonEngine),
]);
const basic = simulator.active;
assert(basic);
if (action === "build") {
  const base = "/plan-visualizer/";
  await build({
    base,
    logLevel: "error",
    build: { outDir: site },
    plugins: [
      lessonPlugin(basic),
      fullPlansPlugin(plans, site),
      customPlansPlugin(active),
      {
        name: "private-plan-viz",
        enforce: "pre",
        resolveId(id) {
          // Resolve all package exports together, preserving Vite's WASM ?url.
          const [name] = id.split("?", 1);
          if (name === "plan-viz" || name.startsWith("plan-viz/"))
            return viz.resolve(name) + id.slice(name.length);
        },
      },
    ],
    define: {
      __SIMULATOR_ENABLED__: true,
      __SIMULATOR_NOTICES__: JSON.stringify(basic.base),
      __LOCAL_QUERY_ENGINE__: true,
      __QUERY_ENGINE_BASE__: JSON.stringify(base + path),
      __CUSTOM_PLANS_PREVIEW__: true,
    },
  });
  stageRelease(site, release);
  stageSimulator(site, simulator);
  stageFullPlans(site, plans);
  stageCustomPlans(site, custom);
} else {
  verifyCustomPlans(site, custom);
  verifySimulator(site, simulator);
  verifyFullPlans(site, plans);
  execFileSync("npm", ["run", "test:e2e", "--", ...args], {
    stdio: "inherit",
    env: {
      ...process.env,
      QUERY_TEST_RELEASE: browserTestMode(site, release),
      SIMULATOR_TEST_REVISION: basic.revision,
      SIMULATOR_TEST_DIGEST: basic.digest,
      FULL_PLANS_TEST_DATA: JSON.stringify(plans.testData),
      CUSTOM_PLANS_REVIEW: "true",
      CUSTOM_PLANS_TEST_REVISION: revision,
      CUSTOM_PLANS_TEST_PROVENANCE: lessonEngine.sha256,
      CUSTOM_TEST_PARSER: viz.resolve("plan-viz/parser"),
    },
  });
}
