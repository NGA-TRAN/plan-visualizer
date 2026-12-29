// Run a release-format tarball locally. Never write dist/ or change approval.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { verifyCandidate } from "./query-archive.ts";
import { browserTestMode, buildRelease } from "./query-release.ts";

const [action, archive, version, sha256, licenseSha256, noticeSha256, ...args] =
  process.argv.slice(2);
assert(
  (action === "build" || action === "test") &&
    archive &&
    version &&
    [sha256, licenseSha256, noticeSha256].every((hash) =>
      /^[a-f0-9]{64}$/.test(hash),
    ),
  "Expected build|test ARCHIVE VERSION SHA256 LICENSE_SHA256 NOTICE_SHA256 [test options]",
);
const stat = statSync(archive);
assert(stat.isFile() && stat.size <= 64 * 1024 * 1024);
const { files, declarations } = verifyCandidate(readFileSync(archive), {
  version,
  sha256,
  licenseSha256,
  noticeSha256,
});
const site = "build/query-review/site";
const release = {
  active: sha256,
  previous: [],
  runtimes: new Map([[sha256, files]]),
};
process.env.GITHUB_PAGES = "true";
if (action === "build") {
  // Keep declarations out of the browser site and separate from dev staging.
  const dir = "build/query-review/types";
  mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of declarations)
    writeFileSync(join(dir, name), bytes);
  await buildRelease(site, release);
  console.log(`Local Query Engine review only: ${version} · ${sha256}`);
} else {
  execFileSync("npm", ["run", "test:e2e", "--", ...args], {
    stdio: "inherit",
    env: {
      ...process.env,
      QUERY_TEST_RELEASE: browserTestMode(site, release),
      QUERY_CANDIDATE_REVIEW: "true",
    },
  });
}
