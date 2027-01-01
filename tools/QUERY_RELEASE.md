# Query Engine and Plan Simulator Pages release

Pages uses `npm run build:pages` to fetch the reviewed Query Engine npm
archive and Plan Simulator release assets at build time.
`npm run build` remains Visualizer only. The development preview in
`CONTRIBUTING.md` is never a source of release files.

## Local checks

From the host root with Node 24.21.0 and all local preview flags unset:

```sh
volta run --node 24.21.0 npm ci
volta run --node 24.21.0 npm run lint
volta run --node 24.21.0 npm run type-check
volta run --node 24.21.0 node node_modules/typescript/bin/tsc -p tools/tsconfig.query-release.json
GITHUB_PAGES=true volta run --node 24.21.0 node --test tools/query-release.test.ts
```

Tests use synthetic archives, simulated approvals and in-memory responses,
not real release downloads. They exercise the private preview build and
its existing tests, the release/rollback Vite builds, staged files, notice
pairing, Workbox exclusions and the combined artifact under ignored `build/`.
They do not execute an engine or start a browser server. The tools have a
separate TypeScript project so the host build does not depend on them.

## Archive and approval record

Before publishing **anything**, obtain the rights holders' decision on the
compiled JS/WASM and supporting code, datasets and presets, public downloads,
browser execution and caching, redistribution and reuse in forks. Review the
actual files, origin/reproducibility, declaration compatibility, license,
attribution and third-party notices, including the host's separate obligations.
Publishing an npm package is itself distribution. The host license does not
establish rights to an engine. A marker or checksum cannot grant permission.

Only after approval, record the **exact** decision reference, permissions,
reviewed archive SHA-256 and raw LICENSE and NOTICE SHA-256 values in a reviewed
source change to `approvedPlan()` in `query-release.ts`. The record must bind
the approval to the same digest as its immutable version and URL pin. Never
include internal records, credentials, private URLs or local paths. There is no
environment, command-line, local archive or latest-version fallback. The only
permitted release URL is
`https://registry.npmjs.org/plan-query-engine/-/plan-query-engine-<VERSION>.tgz`.
Fetch it at build time, without redirects or credentials. Never resolve a
moving tag or download code from the registry in the user's browser.

The public format is a gzip-compressed POSIX ustar file, at most
64 MiB compressed and 96 MiB expanded. Exactly eleven nonempty regular members
under `package/`, without directory records, links or extended headers:

- `index.js`, `worker.js`, `plan_query_engine.js`, `plan_query_engine_bg.wasm`
- `index.d.ts`, `queryApi.d.ts`, `manifest.json`, `package.json`
- `LICENSE`, `NOTICE` (UTF-8)
- `README.md` (npm documentation, not copied to Pages)

Only `0.1.0-alpha.1` uses the original ten-file layout without `README.md`.

The ESM package must identify `plan-query-engine`, `Apache-2.0`, `./index.js`
and `./index.d.ts`. The engine manifest must declare numeric `apiVersion: 1`,
`datafusion: "56.0.0"` and Tiny shop and Bike share v1, in that order.
Only an explicit `simulationInputs: 2` approval adds Medium shop v1 as
the third manifest entry. Display order comes from `learning.order`.
Dev staging and private previews accept only `private: true` packages with
no distribution marker. The [local candidate review](../CONTRIBUTING.md#local-review-of-a-release-format-query-engine-candidate)
checks the release format and three supplied digests in an isolated build;
it cannot approve a release or populate `dist/`.
The release path rejects private packages and requires a new build:
`distribution: "public"` in `manifest.json`, with `version` in both JSON
files matching the release pin. Never relabel or ship the local preview.
The downloader checks all approvals before any request and each digest before
decompression. Only the four runtime files and the two `.txt` documents (NOTICE
with a UTF-8 BOM) go to `dist/query-engine/<full-archive-sha256>/`.

## Simulator Basic Operators

`approvedSimulator()` in `simulator-release.ts` pins the source revision,
distribution decision and bundle digest. Download only the five assets from
`https://github.com/NGA-TRAN/plan-simulator/releases/download/operators-<revision>/`
without credentials. To reproduce the digest, hash the 40-character revision
as lowercase ASCII followed by the raw 32-byte SHA-256 of each file in order:
`lessons.js`, `plan_sim_datafusion.js`, `plan_sim_datafusion_bg.wasm`,
`LICENSE.txt`, `NOTICE.txt`. Compare the result with the reviewed release
before changing either digest field.

The host bundles `lessons.js` into the lazy Simulator panel with its own React.
The runtime goes under `simulator/<digest>/datafusion/` and the two documents
under `simulator/<digest>/`. The service worker precaches none of these.
Keep additional approved bundles needed by the previous two deployments in
`retained` (one per distinct non-active revision). To hide Simulator, set
`active` to `null` and keep those bundles for open tabs. Disable Simulator
before disabling Query Engine.

## Curated Query Plans (Plan Lessons in the three-mode build)

`full-plans-release.ts` pins Query Plans separately from Basic Operators.
The Pages command fetches the archive and its `.sha256` sidecar from
`query-plans-<revision>` without credentials. Verify the archive digest before
opening it, then the independent `bundle/SHA256SUMS` digest, exact member list,
revision, embedding contract, engine provenance, SQL and plan evidence.
Both digests must be reviewed when replacing the release.

Only the lazy lesson, catalog metadata and three attribution files belong in
the site. Serve `LICENSE`, `NOTICE` and the supplemental `SAMPLE_NOTICE.txt`
as text under `full-plans/<revision>/`. Never stage the archive, declarations
or evidence directory. Browser tests run the pinned engine independently and
compare both native plans and complete results against that evidence.

Keep `lessonEngine` at the version that produced the evidence (Alpha 4).
Changing the active engine does not change that provenance. Reproduce both
SQL fingerprints, all four physical plans and complete results using the
active WASM, including the sorted scan recommendations. Retain the notices
for any revision still needed by the two previous hosts.

## Submitted Query Plans (internal name: Custom Plans)

The production switch is off. `approvedCustomPlans()` returns no active pin.
Neither a GitHub release nor an npm version is inferred from a local review.
For the isolated review, supply the three exact inputs pinned in
`review-custom-plans.ts`:

```sh
node tools/review-custom-plans.ts build "$query_tgz" "$viz_tgz" "$bundle"
node tools/review-custom-plans.ts test "$query_tgz" "$viz_tgz" "$bundle"
GITHUB_PAGES=true npx vite preview --outDir build/custom-plans-review/v2 --host 127.0.0.1 --port 5211 --strictPort
```

This serves private artifacts on loopback only. Never upload the review
directory, copy it into `dist/` or use it as a historical host.

The three-mode review and release suites run `tests/query-samples.dev.ts`.
It exercises Run, Explain and Explain Analyze for each sample and both Bike
share layouts. For each submission it checks the exported diagram, then
compares Simulator's columns and all result pages against Query Engine's
Run output, ignoring row order but keeping duplicates. Generated series
and Inline values must instead report `UNSUPPORTED_SOURCE`. When adding a
sample, update the expected catalog and verify its playback classification.
`tests/visualizer.spec.ts` checks the built-in diagram exports independently
of the Query Engine and Simulator release settings.

Before enabling the three modes together:

1. Review and pin the exact public `plan-viz` npm version and lockfile
   integrity. Verify `plan-viz/parser`, the renderer, WASM and license come
   from that one package. Remove the temporary parser declaration in
   `src/vite-env.d.ts` and the private package credit substitution when
   retiring the review builder. Check current and retained dependency credits
   before adding the new lockfile digest to `verify-host-notices.mjs`.
2. Obtain the public Query Engine archive, rights decision and raw digests
   above. Approve the v2 catalog explicitly. If both previous hosts still
   use Alpha 4, set `previous: [lessonEngine, lessonEngine]`. Recheck
   successful deployments just before merging.
3. Confirm the final Simulator packaging. The adapter expects a fixed GitHub
   release tag with `SHA256SUMS` and five individual assets in inventory
   order: `custom-plans.js`, `custom-plans.d.ts`, `LICENSE`, `NOTICE`,
   `REVISION`. If upstream publishes an archive, review and verify that
   format before activating. Pin the source revision, inventory SHA-256,
   rights decision, matching engine archive SHA-256 and `plan-viz` version.
   Compare anonymous downloads with the reviewed bytes. The host imports
   the player lazily and serves only its two text notices under
   `custom-plans/<revision>/`. Source data and SQL never go in navigation links.
4. Check Join → Project against the final packages: eight rows, an `Int64`
   fourth column equal to twice the amount, and consistent computed values
   after rewind. Run the full browser matrix, including edited SQL, diagnostics,
   all three actions for every sample, paused playback, old history entries,
   both layouts, mobile and themes. Check both local and release builds.
   Update the README and user guide to match the release status.

To roll back to two modes, restore the previous active engine and disable the
submitted-plan pin together. Retain the newer engine and Simulator revision
for affected older tabs while still approved. Rebuild rather than copying a
previous site. Check an old tab can load its original lazy chunks, execute a
query, open its simulation, and load the correct license and notices.

## Deployment sequence

1. Pin the active approval and any additional runtimes from the **two previous
   successful deployments**, newest first. `null` means the slot requires
   no additional runtime: Visualizer only or the same pin as the current
   build. Advance the slots even for host-only updates. When changing or disabling
   the engine, explicitly retain the previous active hashes for their slots.
   Never advance on a failed build, reuse a version for new bytes, or
   recursively import previous output trees. Recheck continuing rights on
   every retained pin. Unavailable, withdrawn or changed assets block the build.
2. After lint and type checks, `GITHUB_PAGES=true node tools/query-release.ts build`
   is the separate candidate build command. It compiles the host for Pages
   with only the active digest selected and adds all approved runtimes **after**
   Workbox. The host worker precaches `notices.html` but leaves the engine's
   license and notices to the server, including on rollback. No engine files
   are precached. Private preview flags are rejected before downloading.
3. Run `GITHUB_PAGES=true node tools/query-release.ts test` before retention.
   It checks the clean panel against the active digest and compares every
   staged runtime and notice with the approved archives before running
   Playwright. An enabled release runs the Alpha suite; a disabled release
   tests the Visualizer alone even when old runtimes are still present.
   `QUERY_TEST_RELEASE` is internal to these tests; it cannot enable a build
   or supply an approval. Do not use preview flags for a release.

   For the existing open-tab host retention step, rebuild
   the two successful revisions with **their original build modes and pins**
   so the hashed lazy panel and its dependencies are also available. Use
   `npm run build` for a Visualizer-only revision and the approved release
   build for an enabled revision. Use clean outputs before retention, never
   a merged Pages tree. The workflow runs this step **after** Workbox
   and the browser tests, before upload:

   ```sh
   GITHUB_PAGES=true node tools/query-release.ts retain "$newest/dist" "$older/dist"
   GITHUB_PAGES=true node tools/query-release.ts verify
   node tools/verify-host-notices.mjs dist "$newest" "$older"
   ```

   Supply one directory per previous deployment slot in order, including
   Visualizer-only slots. The command checks panel digests against those
   slots and adds missing hashed JS, CSS, WOFF2 and WASM assets only. It
   rejects links, unexpected layouts and URL collisions with different
   contents. Neither HTML, workers at the site root nor `query-engine/`
   directories are copied. The caller must still obtain the exact trusted
   revisions from successful deployments: a matching panel digest does not
   identify the host commit. Review licenses for retained chunks as well
   as the current build. Never supply private or unreviewed builds.

4. On the combined site run `GITHUB_PAGES=true node tools/query-release.ts verify`.
   It independently retrieves and rechecks the approved set, compares every
   runtime file and both notices, requires a panel referencing each approved
   digest, rejects unknown digest references and checks `sw.js`.
   The host notices check takes the previous checkout roots, not their
   build directories, to verify the lockfiles alongside the combined assets.
   Inspect the entire site separately for unintended content and
   confirm the pinned host and actual engine in browser tests before release.
   Exercise lazy loading from old tabs, license links, missing assets, activation
   with open editors, cold Visualizer network isolation and offline reopening.
   Static checks cannot substitute for those tests.

For rollback, restore the reviewed host revision with its previous active pin
or set `active` to `null` to hide the tool. Still retain the two successful
pre-rollback slots, **including the newer engine** if still approved. For
example, A → B → C → B serves B and C on the last build, then disabling serves
B and C for old tabs only. Once all slots are empty, use the ordinary build.
The window does not guarantee older tabs, offline SQL, or revocation of bytes
already downloaded. Do not retain a runtime whose rights have been withdrawn.
