// Local rehearsal only. Never use a working checkout or populate dist.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  verifyFullPlans,
  verifyFullPlansArchive,
} from "./full-plans-release.ts";
import {
  approvedPlan,
  browserTestMode,
  buildRelease,
  prepareRelease,
} from "./query-release.ts";
import { lessonBundle, verifySimulator } from "./simulator-release.ts";

const site = "build/full-plans-review/site";
const [action, operators, plans, ...args] = process.argv.slice(2);
assert(
  operators && plans && (action === "build" || action === "test"),
  "Usage: node tools/review-full-plans.ts build|test <Basic Operators RC directory> <Query Plans RC directory> [test options]",
);
const sha256 = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
function checkedFile(path: string, digest: string) {
  assert(lstatSync(path).isFile(), path);
  const bytes = readFileSync(path);
  assert.equal(sha256(bytes), digest, `Changed ${path}`);
  return bytes;
}

// Pin each transport separately. Only the extracted, verified browser files
// enter the local build. Nothing here is a production release approval.
checkedFile(
  resolve(operators, "../basic-operators-alpha.2.tar.gz"),
  "fe78ead56efc13cc6e883fe3ec5a81a583272619edb1c54c36fbb351e788095c",
);
const basicDir = resolve(operators, "bundle");
const basicFiles = new Map(
  readdirSync(basicDir).map((name) => {
    const path = resolve(basicDir, name);
    assert(lstatSync(path).isFile(), name);
    return [name, readFileSync(path)] as const;
  }),
);
const active = lessonBundle(
  "c1835bbe06494d1fce1a38d932869a51d7fcf411",
  basicFiles,
);
assert.equal(
  active.digest,
  "bc76b08427d317530cd743cb5098fd514d27de872368d5262c7ec475500ae619",
  "Expected Basic Operators Alpha 2 RC1, including license and notices",
);
const simulator = { active, retained: [] };
const plan = approvedPlan();
assert(plan.active);
const fullPlans = verifyFullPlansArchive(
  readFileSync(resolve(plans, "../query-plans-alpha.1.tar.gz")),
  plan.active,
);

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
