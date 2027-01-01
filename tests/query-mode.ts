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

export const simulatorRevision = process.env.SIMULATOR_TEST_REVISION;
export const simulatorReview = process.env.SIMULATOR_REVIEW;
if (simulatorReview) {
  assert(["without-notices", "with-notices"].includes(simulatorReview));
  assert(simulatorRevision);
}
if (simulatorRevision) {
  assert(alpha && !preview && process.env.LOCAL_SIMULATOR !== "true");
  assert.match(simulatorRevision, /^[0-9a-f]{40}$/);
}
export const simulatorEnabled =
  !!simulatorRevision || process.env.LOCAL_SIMULATOR === "true";
const candidateReview = process.env.QUERY_CANDIDATE_REVIEW === "true";
if (candidateReview) assert(release && alpha && !simulatorEnabled);
export const fullPlansEnabled = !!process.env.FULL_PLANS_TEST_DATA;
if (fullPlansEnabled) assert(simulatorRevision && !simulatorReview);
export const customPreview = process.env.CUSTOM_PLANS_REVIEW === "true";
export const customRevision = process.env.CUSTOM_PLANS_TEST_REVISION;
export const customReview = process.env.CUSTOM_PLANS_TEST_PROVENANCE;
if (customPreview || customRevision) assert(customReview);
if (customReview) {
  assert(fullPlansEnabled && release && !process.env.FULL_PLANS_REVIEW);
  assert.match(customRevision ?? "", /^[a-f0-9]{40}$/);
  assert.match(customReview, /^[a-f0-9]{64}$/);
}
export const testSite = customPreview
  ? "build/custom-plans-review/v2"
  : process.env.FULL_PLANS_REVIEW
    ? "build/full-plans-review/site"
    : candidateReview
      ? "build/query-review/site"
      : simulatorReview
        ? "build/simulator-review/site"
        : "dist";
