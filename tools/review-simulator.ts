// Loopback-only release rehearsal. This script never writes the Pages upload
// directory or changes the public approval record.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  approvedPlan,
  browserTestMode,
  buildRelease,
  prepareRelease,
} from "./query-release.ts";
import { lessonBundle, verifySimulator } from "./simulator-release.ts";

// Local handoff only. Neither value enables the public Simulator.
const revision = "3f431a80a50b5236be4bcd6c4cdabdc256f222be";
const expectedDigest =
  "f98fb8099d0c10c3f31884e87d5cfede4a2336c554506279421e8216fc57b3aa";
const root = "build/simulator-review";
const site = `${root}/site`;
const action = process.argv[2];
assert(action === "build" || action === "test", "Expected build or test");
const dir = join(root, revision, "bundle");
const files = new Map<string, Buffer>();
for (const name of readdirSync(dir)) {
  const path = join(dir, name);
  assert(lstatSync(path).isFile(), `Unexpected bundle entry ${name}`);
  files.set(name, readFileSync(path));
}
const active = lessonBundle(revision, files);
assert.equal(active.digest, expectedDigest, "Unexpected Simulator candidate");
const simulator = { active, retained: [] };
process.env.GITHUB_PAGES = "true";
const query = await prepareRelease(approvedPlan());
if (action === "build") {
  await buildRelease(site, query, simulator);
  console.log(
    `Local ${files.size}-file review only: ${revision} · ${active.digest}`,
  );
} else {
  verifySimulator(site, simulator);
  execFileSync("npm", ["run", "test:e2e", "--", ...process.argv.slice(3)], {
    stdio: "inherit",
    env: {
      ...process.env,
      QUERY_TEST_RELEASE: browserTestMode(site, query),
      SIMULATOR_TEST_REVISION: revision,
      SIMULATOR_REVIEW: "with-notices",
    },
  });
}
