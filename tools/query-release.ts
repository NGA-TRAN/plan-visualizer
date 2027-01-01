import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import {
  approvedCustomPlans,
  customPlansPlugin,
  prepareCustomPlans,
  stageCustomPlans,
  verifyCustomPlans,
  type CustomPlans,
} from "./custom-plans-release.ts";
import {
  fullPlansPlugin,
  prepareFullPlans,
  stageFullPlans,
  verifyFullPlans,
  type FullPlans,
} from "./full-plans-release.ts";
import {
  checkApproval,
  verifyArchive,
  type Approval,
} from "./query-archive.ts";
import {
  approvedSimulator,
  lessonPlugin,
  prepareSimulator,
  stageSimulator,
  verifySimulator,
  type Simulator,
} from "./simulator-release.ts";

export type { Approval };
export type ReleasePlan = {
  active: Approval | null;
  // Additional pins for the two previous hosts, newest first. A null
  // slot needs no extra runtime (Visualizer only or the current pin).
  previous: (Approval | null)[];
};

// Only source-controlled releases. Never resolve a moving npm tag or
// accept an override from an archive, CLI flag or environment variable.
// The provenance of the curated plans stays fixed when the live engine changes.
export const lessonEngine: Approval = {
  version: "0.1.0-alpha.4",
  url: "https://registry.npmjs.org/plan-query-engine/-/plan-query-engine-0.1.0-alpha.4.tgz",
  sha256: "6dd5bdb74d0adb2c0511c380a702c69d683ccedbe6e56c90de8813c885fd09dc",
  rights: {
    decision:
      "Apache-2.0, Tiny shop and Bike share v1; https://github.com/NGA-TRAN/plan-query-engine/releases/tag/v0.1.0-alpha.4",
    approvedSha256:
      "6dd5bdb74d0adb2c0511c380a702c69d683ccedbe6e56c90de8813c885fd09dc",
    browserUseAndCaching: true,
    publicReleaseAndForks: true,
    datasetsAndPresets: true,
    licenseSha256:
      "a60eea817514531668d7e00765731449fe14d059d3249e0bc93b36de45f759f2",
    noticeSha256:
      "29fd6f1d3bdb6cfd48cd9b35eda69c9ec963bf45ba62c77392658a859541933d",
  },
};

export function approvedPlan(): ReleasePlan {
  return {
    active: {
      version: "0.1.0-alpha.5",
      url: "https://registry.npmjs.org/plan-query-engine/-/plan-query-engine-0.1.0-alpha.5.tgz",
      sha256:
        "3398d9be2cb1de706f37e458ee754a8721fadaf2781b248cb7ccc6848dc526ef",
      simulationInputs: 2,
      rights: {
        decision:
          "Apache-2.0, Tiny shop, Medium shop and Bike share v1; https://github.com/NGA-TRAN/plan-query-engine/releases/tag/v0.1.0-alpha.5",
        approvedSha256:
          "3398d9be2cb1de706f37e458ee754a8721fadaf2781b248cb7ccc6848dc526ef",
        browserUseAndCaching: true,
        publicReleaseAndForks: true,
        datasetsAndPresets: true,
        licenseSha256:
          "a60eea817514531668d7e00765731449fe14d059d3249e0bc93b36de45f759f2",
        noticeSha256:
          "29fd6f1d3bdb6cfd48cd9b35eda69c9ec963bf45ba62c77392658a859541933d",
      },
    },
    // fd18b08 and bd2c990 both use alpha.4.
    previous: [lessonEngine, lessonEngine],
  };
}

async function download(url: string) {
  return fetch(url, {
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(120_000),
  });
}

export async function prepareRelease(
  plan: ReleasePlan,
  get: (url: string) => Promise<Response> = download,
) {
  assert(plan.previous.length <= 2);
  const pins = new Map<string, Approval>();
  for (const pin of [plan.active, ...plan.previous]) {
    if (pin === null) continue;
    checkApproval(pin);
    const other = pins.get(pin.version);
    if (other) assert.deepEqual(pin, other, "A release version is immutable");
    pins.set(pin.version, pin);
  }
  assert(pins.size, "No approved runtime");
  const runtimes = new Map<string, Map<string, Buffer>>();
  for (const pin of pins.values()) {
    const response = await get(pin.url);
    assert(
      response.status === 200 && response.body,
      `Release HTTP ${response.status}`,
    );
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      assert(size <= 64 * 1024 * 1024, "Release archive too large");
      chunks.push(chunk);
    }
    runtimes.set(pin.sha256, verifyArchive(pin, Buffer.concat(chunks)));
  }
  return {
    active: plan.active?.sha256 ?? null,
    previous: plan.previous.map((pin) => pin?.sha256 ?? null),
    runtimes,
  };
}

type Release = Awaited<ReturnType<typeof prepareRelease>>;

function checkHost(site: string, release: Release) {
  assert(lstatSync(site).isDirectory());
  const sw = readFileSync(join(site, "sw.js"), "utf8");
  assert.doesNotMatch(
    sw,
    /query-engine\/|QueryPanel-|plan_query_engine|plan_\w+_datafusion|\.arrow\b/i,
    "Workbox must not precache optional assets",
  );
  // Include lazy chunks retained from previous hosts. Fail closed if they
  // need a digest outside the current approval window.
  const assets = join(site, "assets");
  assert(lstatSync(assets).isDirectory());
  const references = new Set<string>();
  for (const entry of readdirSync(assets, {
    withFileTypes: true,
    recursive: true,
  })) {
    assert(!entry.isSymbolicLink(), "Unexpected asset link");
    if (!entry.isFile() || !entry.name.endsWith(".js")) continue;
    const js = readFileSync(join(entry.parentPath, entry.name), "utf8");
    const panel = entry.name.startsWith("QueryPanel-");
    if (panel) assert(js.includes("query-engine/"), "Missing panel runtime");
    for (const match of js.matchAll(/query-engine\/([^/"'`]*)/g)) {
      assert(
        release.runtimes.has(match[1]),
        `Unapproved runtime in ${entry.name}`,
      );
      if (panel) {
        assert(js.includes(`/plan-visualizer/query-engine/${match[1]}/`));
        references.add(match[1]);
      }
    }
  }
  if (release.active) {
    assert(
      references.has(release.active),
      "Build does not reference active engine",
    );
  }
  return references;
}

export function verifySite(site: string, release: Release) {
  const references = checkHost(site, release);
  for (const digest of release.runtimes.keys()) {
    assert(references.has(digest), `Missing retained QueryPanel for ${digest}`);
  }
  verifyRuntimes(site, release);
}

// Before host retention the build has only the active panel, but already
// includes the full runtime window. Never run browser tests on changed bytes.
export function browserTestMode(site: string, release: Release) {
  const panels = checkHost(site, release);
  assert.deepEqual(
    [...panels],
    release.active ? [release.active] : [],
    "Unexpected panel before retention",
  );
  verifyRuntimes(site, release);
  return release.active ?? "disabled";
}

export function testRelease(
  release: Release,
  simulator: Simulator,
  plans?: FullPlans,
  custom: CustomPlans = { active: null, retained: [] },
) {
  rejectPreview();
  verifySimulator("dist", simulator);
  if (plans) verifyFullPlans("dist", plans);
  verifyCustomPlans("dist", custom);
  execFileSync("npm", ["run", "test:e2e"], {
    env: {
      ...process.env,
      QUERY_TEST_RELEASE: browserTestMode("dist", release),
      SIMULATOR_TEST_REVISION: simulator.active?.revision ?? "",
      SIMULATOR_TEST_DIGEST: simulator.active?.digest ?? "",
      FULL_PLANS_TEST_DATA: plans && JSON.stringify(plans.testData),
      ...(custom.active && {
        CUSTOM_PLANS_TEST_REVISION: custom.active.revision,
        CUSTOM_PLANS_TEST_PROVENANCE: lessonEngine.sha256,
        CUSTOM_TEST_PARSER: createRequire(import.meta.url).resolve(
          "plan-viz/parser",
        ),
      }),
    },
    stdio: "inherit",
  });
}

// Inputs are clean rebuilds of successful hosts, not merged Pages trees.
// Check the entire window before writing. Never overwrite a URL, even when
// the older file has the same apparent Vite hash.
export function retainHostAssets(
  site: string,
  release: Release,
  hosts: string[],
) {
  assert.equal(hosts.length, release.previous.length, "Wrong host count");
  checkHost(site, release);
  verifyRuntimes(site, release);
  const assets = join(site, "assets");
  const current = new Set(readdirSync(assets));
  const pending = new Map<string, Buffer>();
  for (const [index, host] of hosts.entries()) {
    const pin = release.previous[index];
    const references = checkHost(host, { ...release, active: null });
    // A host-only update can reuse the current runtime. No other historical
    // digest is valid for an empty slot, even if approved for another slot.
    if (!pin && release.active) references.delete(release.active);
    assert.deepEqual(
      [...references],
      pin ? [pin] : [],
      `Wrong host for slot ${index}`,
    );
    const source = join(host, "assets");
    for (const entry of readdirSync(source, { withFileTypes: true })) {
      const name = entry.name;
      assert(
        entry.isFile() && /-[\w-]{8}\.(js|css|wasm|woff2)$/.test(name),
        `Unexpected asset: ${name}`,
      );
      const bytes = readFileSync(join(source, name));
      const existing = current.has(name)
        ? readFileSync(join(assets, name))
        : pending.get(name);
      if (existing) assert(existing.equals(bytes), `Asset collision: ${name}`);
      else pending.set(name, bytes);
    }
  }
  for (const [name, bytes] of pending)
    writeFileSync(join(assets, name), bytes, { flag: "wx" });
  verifySite(site, release);
}

function verifyRuntimes(site: string, release: Release) {
  const root = join(site, "query-engine");
  assert(lstatSync(root).isDirectory());
  assert.deepEqual(
    readdirSync(root).sort(),
    [...release.runtimes.keys()].sort(),
  );
  for (const [digest, files] of release.runtimes) {
    const dir = join(root, digest);
    assert(lstatSync(dir).isDirectory());
    assert.deepEqual(readdirSync(dir).sort(), [...files.keys()].sort());
    for (const [name, bytes] of files) {
      const path = join(dir, name);
      assert(lstatSync(path).isFile());
      assert(readFileSync(path).equals(bytes), `Unexpected contents: ${path}`);
    }
  }
}

// Run only after Workbox. Reconstruct the complete window from reviewed
// archives, never from a previous dist, local preview or merged site.
export function stageRelease(site: string, release: Release) {
  checkHost(site, release);
  const root = join(site, "query-engine");
  mkdirSync(root); // A pre-existing tree (even a symlink) is an error.
  for (const [digest, files] of release.runtimes) {
    const dir = join(root, digest);
    mkdirSync(dir);
    for (const [name, data] of files) {
      writeFileSync(join(dir, name), data, { flag: "wx" });
    }
  }
  verifyRuntimes(site, release);
}

function rejectPreview() {
  for (const key of [
    "QUERY_ARCHIVE",
    "QUERY_SHA256",
    "QUERY_ALPHA_PREVIEW",
    "QUERY_CANDIDATE_REVIEW",
    "LOCAL_QUERY_ENGINE",
    "LOCAL_SIMULATOR",
    "SIMULATOR_REVIEW",
    "SIMULATOR_TEST_REVISION",
    "SIMULATOR_TEST_DIGEST",
    "FULL_PLANS_REVIEW",
    "FULL_PLANS_TEST_DATA",
    "CUSTOM_PLANS_REVIEW",
    "CUSTOM_PLANS_TEST_REVISION",
    "CUSTOM_PLANS_TEST_PROVENANCE",
    "CUSTOM_TEST_PARSER",
  ]) {
    assert(!(key in process.env), "Unset all private preview variables");
  }
}

export async function buildRelease(
  site: string,
  release: Release,
  simulator: Simulator = { active: null, retained: [] },
  plans?: FullPlans,
  custom: CustomPlans = { active: null, retained: [] },
) {
  rejectPreview();
  const lessons = simulator.active;
  if (custom.active) {
    assert(plans && lessons, "Query Plans requires both lesson modes");
    const pin = approvedCustomPlans().active;
    assert(pin && pin.revision === custom.active.revision);
    assert.equal(pin.engineSha256, release.active);
  }
  if (plans) {
    assert(lessons && !lessons.review);
    assert.equal(
      plans.engine,
      custom.active ? lessonEngine.sha256 : release.active,
      "Wrong engine for Query Plans",
    );
  }
  if (lessons) {
    assert(release.active, "Simulator requires Query Engine");
    if (lessons.review) assert.equal(site, "build/simulator-review/site");
  }
  const { build } = await import("vite");
  const base = "/plan-visualizer/";
  await build({
    base,
    logLevel: "error",
    build: { outDir: site },
    plugins: [
      lessons && lessonPlugin(lessons),
      plans && fullPlansPlugin(plans, site),
      custom.active && customPlansPlugin(custom.active),
    ],
    define: {
      __SIMULATOR_ENABLED__: !!lessons,
      __SIMULATOR_NOTICES__: JSON.stringify(
        lessons && !lessons.review ? lessons.base : "",
      ),
      __LOCAL_QUERY_ENGINE__: release.active !== null,
      __QUERY_ENGINE_BASE__: JSON.stringify(
        release.active
          ? `${base}query-engine/${release.active}/`
          : `${base}query-engine/`,
      ),
    },
  });
  stageRelease(site, release);
  stageSimulator(site, simulator);
  if (plans) stageFullPlans(site, plans);
  stageCustomPlans(site, custom);
}

if (import.meta.main) {
  rejectPreview();
  const plan = approvedPlan();
  const [action, ...hosts] = process.argv.slice(2);
  assert(
    action === "retain"
      ? hosts.length === plan.previous.length
      : !hosts.length && ["build", "test", "verify"].includes(action),
    "Usage: node tools/query-release.ts build|test|verify|retain [prior-dist ...]",
  );
  assert.equal(process.env.GITHUB_PAGES, "true", "Expected GITHUB_PAGES=true");
  const pins = approvedSimulator();
  const customPins = approvedCustomPlans();
  assert.equal(
    !!customPins.active,
    plan.active?.simulationInputs === 2,
    "Approve the v2 engine and Query Plans together",
  );
  const [release, simulator, plans, custom] = await Promise.all([
    prepareRelease(plan),
    prepareSimulator(pins),
    plan.active && pins.active ? prepareFullPlans(lessonEngine) : undefined,
    prepareCustomPlans(customPins, plan.active),
  ]);
  if (action === "build")
    await buildRelease("dist", release, simulator, plans, custom);
  else if (action === "test") testRelease(release, simulator, plans, custom);
  else {
    if (action === "retain") retainHostAssets("dist", release, hosts);
    else verifySite("dist", release);
    verifySimulator("dist", simulator, true);
    if (plans) verifyFullPlans("dist", plans, true);
    verifyCustomPlans("dist", custom, true);
  }
}
