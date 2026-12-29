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

const revision = "0614cbe7b7c7daca93fcc2219077a5adc973b5ab";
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
// The first review can run without attribution. Once supplied, both texts
// are mandatory and the local site exercises the exact five-file build.
const incomplete = !files.has("LICENSE.txt") && !files.has("NOTICE.txt");
const active = lessonBundle(revision, files, incomplete);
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
      SIMULATOR_REVIEW: incomplete ? "without-notices" : "with-notices",
    },
  });
}
