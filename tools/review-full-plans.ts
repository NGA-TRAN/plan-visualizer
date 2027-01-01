// Local rehearsal only. Never use a working checkout or populate dist.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { unpackUstar } from "./query-archive.ts";
import { verifyFullPlans, verifyFullPlansFiles } from "./full-plans-release.ts";
import {
  approvedPlan,
  browserTestMode,
  buildRelease,
  prepareRelease,
} from "./query-release.ts";
import { lessonBundle, verifySimulator } from "./simulator-release.ts";

const site = "build/full-plans-review/site";
const [action, basicDir, plansDir, ...args] = process.argv.slice(2);
assert(
  basicDir && plansDir && (action === "build" || action === "test"),
  "Usage: node tools/review-full-plans.ts build|test <Basic Operators directory> <Query Plans directory> [test options]",
);

// Check staged files against the exact transport using the Pages archive reader.
// No local extraction, sibling build or fallback to a published Simulator.
function candidateFiles(dir: string, digest: string, maxBytes: number) {
  const name = basename(dir);
  const path = resolve(dir, "..", `${name}.tar.gz`);
  const archive = readFileSync(path);
  assert.equal(createHash("sha256").update(archive).digest("hex"), digest);
  assert.equal(
    readFileSync(`${path}.sha256`, "utf8").trimEnd(),
    `${digest}  ${name}.tar.gz`,
  );
  const files = new Map<string, Buffer>();
  for (const key of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    const file = join(dir, key);
    const stat = lstatSync(file);
    if (stat.isDirectory()) continue;
    assert(stat.isFile(), key);
    files.set(key, readFileSync(file));
  }
  const packed = unpackUstar(archive, `${name}/`, [...files.keys()], maxBytes);
  for (const [key, bytes] of files) assert(bytes.equals(packed.get(key)!), key);
  return files;
}

const basic = candidateFiles(
  basicDir,
  "46151881049f6f0e1ce8df5576a31f3270d2234e9dd000232e5c9ec4400ac380",
  64 * 1024 * 1024,
);
const active = lessonBundle(
  "2ad8efbcdd586d43cc981c592f29f1ccd6b6a18a",
  new Map(
    [...basic]
      .filter(([key]) => key.startsWith("bundle/"))
      .map(([key, bytes]) => [key.slice("bundle/".length), bytes]),
  ),
);
assert.equal(
  active.digest,
  "433d1ce4b267fcf6b43986db52ff7bd2fcb67de161ae07c760aeec65680cad1e",
);
const simulator = { active, retained: [] };
const plan = approvedPlan();
assert(plan.active);
const plans = candidateFiles(
  plansDir,
  "ab00793ec4794c4d2273f8372a10f6c0511e20ddba169d7a7c9e0fb388fe1c99",
  2 * 1024 * 1024,
);
const fullPlans = verifyFullPlansFiles(plans, plan.active, {
  revision: "f3686b2f196c61136f0723db50ffd3c424cfa115",
  sumsSha: "2e3c1c365b20f89056053f35642a956c56b0daf8e4eaa900750c7086da089ff6",
  presets: ["hourly-peak", "hourly-peak-join"],
});

process.env.GITHUB_PAGES = "true";
const query = await prepareRelease({ active: plan.active, previous: [] });
console.log(
  `Local review: Basic Operators ${active.revision}, Query Plans ${fullPlans.revision}`,
);
if (action === "build") {
  await buildRelease(site, query, simulator, fullPlans);
} else {
  verifyFullPlans(site, fullPlans);
  verifySimulator(site, simulator);
  execFileSync("npm", ["run", "test:e2e", "--", ...args], {
    stdio: "inherit",
    env: {
      ...process.env,
      QUERY_TEST_RELEASE: browserTestMode(site, query),
      SIMULATOR_TEST_REVISION: active.revision,
      SIMULATOR_TEST_DIGEST: active.digest,
      FULL_PLANS_REVIEW: "true",
      FULL_PLANS_TEST_DATA: JSON.stringify(fullPlans.testData),
    },
  });
}
