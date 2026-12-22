import assert from "node:assert/strict";

// Only test expectations use this value. It cannot enable a build, supply
// an archive, or override the release command's source-controlled approval.
export const release = process.env.QUERY_TEST_RELEASE;
export const preview = process.env.QUERY_ALPHA_PREVIEW === "true";
if (release !== undefined) {
  assert.match(release, /^(?:disabled|[a-f0-9]{64})$/);
  assert.equal(process.env.GITHUB_PAGES, "true");
  assert(!preview && process.env.LOCAL_QUERY_ENGINE !== "true");
}
export const alpha = preview || (!!release && release !== "disabled");
export const digest = preview ? process.env.QUERY_SHA256 : release;
