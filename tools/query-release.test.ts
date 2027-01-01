import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { verifyCandidate } from "./query-archive.ts";
import {
  prepareCustomPlans,
  readCustomPlans,
  stageCustomPlans,
  verifyCustomPlans,
} from "./custom-plans-release.ts";
import {
  prepareFullPlans,
  stageFullPlans,
  verifyFullPlans,
  verifyFullPlansArchive,
} from "./full-plans-release.ts";
import { loadQueryAssets } from "./query-preview.ts";
import {
  lessonBundle,
  prepareSimulator,
  verifySimulator,
} from "./simulator-release.ts";
import {
  browserTestMode,
  buildRelease,
  prepareRelease,
  retainHostAssets,
  stageRelease,
  verifySite,
  type Approval,
} from "./query-release.ts";

function scratch(t: TestContext) {
  mkdirSync("build", { recursive: true });
  const dir = mkdtempSync("build/query-test-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const sha = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");

// These are synthetic test bytes, not a working engine or a license grant.
function fixture(
  t: TestContext,
  version: string,
  change?: (files: Record<string, string>) => void,
  special?: "link" | "duplicate",
) {
  const dir = scratch(t);
  const files: Record<string, string> = {
    "package.json": JSON.stringify({
      name: "plan-query-engine",
      version,
      license: "Apache-2.0",
      type: "module",
      main: "./index.js",
      types: "./index.d.ts",
    }),
    "manifest.json": JSON.stringify({
      version,
      distribution: "public",
      apiVersion: 1,
      datafusion: "56.0.0",
      datasets: [
        { id: "tiny-shop", version: "1" },
        { id: "bike-share", version: "1" },
      ],
    }),
    "index.js": `// bike-share ${version}`,
    "worker.js": `// worker ${version}`,
    "plan_query_engine.js": "// bindings",
    "plan_query_engine_bg.wasm": `fake wasm ${version}`,
    "index.d.ts": "// declarations",
    "queryApi.d.ts": "// declarations",
    "README.md": "# Plan Query Engine\n\nInstall the browser package.",
    LICENSE: `Apache License\nVersion 2.0\nsynthetic fixture ${version}`,
    NOTICE: `Plan Query Engine\nThird-party notices — Query Engine\nApache DataFusion\nOliver Margetts\n${version}`,
  };
  change?.(files);
  mkdirSync(join(dir, "package"));
  for (const [name, data] of Object.entries(files)) {
    const path = join(dir, "package", name);
    if (name === "worker.js" && special === "link")
      symlinkSync("index.js", path);
    else writeFileSync(path, data);
  }
  const members = Object.keys(files).map((name) => `package/${name}`);
  if (special === "duplicate") members.push("package/index.js");
  const bytes = execFileSync(
    "tar",
    ["--format=ustar", "-czf", "-", ...members],
    {
      cwd: dir,
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    },
  );
  const archive = join(dir, "fake.tgz");
  writeFileSync(archive, bytes);
  const pin: Approval = {
    version,
    url: `https://registry.npmjs.org/plan-query-engine/-/plan-query-engine-${version}.tgz`,
    sha256: sha(bytes),
    rights: {
      decision: "SYNTHETIC TEST ONLY",
      approvedSha256: sha(bytes),
      browserUseAndCaching: true,
      publicReleaseAndForks: true,
      datasetsAndPresets: true,
      licenseSha256: sha(files.LICENSE),
      noticeSha256: sha(files.NOTICE),
    },
  };
  return { pin, archive, bytes, files };
}

test("local release review verifies the archive and both notices independently", (t) => {
  const { pin, bytes } = fixture(t, "1.0.0");
  const candidate = {
    version: pin.version,
    sha256: pin.sha256,
    licenseSha256: pin.rights.licenseSha256,
    noticeSha256: pin.rights.noticeSha256,
  };
  const { files, declarations } = verifyCandidate(bytes, candidate);
  assert(!files.has("index.d.ts") && declarations.has("index.d.ts"));
  for (const key of ["sha256", "licenseSha256", "noticeSha256"]) {
    assert.throws(
      () => verifyCandidate(bytes, { ...candidate, [key]: "0".repeat(64) }),
      /mismatch/,
    );
  }
});

test("release commands reject private overrides before downloading", () => {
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
    assert.throws(
      () =>
        execFileSync(process.execPath, ["tools/query-release.ts", "verify"], {
          env: { ...process.env, [key]: "private" },
          stdio: "pipe",
        }),
      /private preview/i,
    );
  }
});

test("validate the entire release window before making any requests", async (t) => {
  const { pin } = fixture(t, "1.0.0");
  const old = fixture(t, "0.9.0").pin;
  const fetcher = t.mock.fn(async () => new Response(null, { status: 500 }));
  for (const invalid of [
    { ...old, rights: undefined },
    { ...old, rights: { ...old.rights, decision: "" } },
    { ...old, rights: { ...old.rights, publicReleaseAndForks: false } },
    { ...old, rights: { ...old.rights, browserUseAndCaching: false } },
    { ...old, rights: { ...old.rights, datasetsAndPresets: false } },
    { ...old, sha256: "f".repeat(64) },
    { ...old, version: "latest" },
    { ...old, url: old.url.replace("0.9.0", "latest") },
    { ...old, url: old.url + "?download" },
    { ...old, url: "file:///private.tgz" },
    { ...old, url: old.url.replace("npmjs.org", "npmjs.org.example.org") },
  ]) {
    await assert.rejects(
      prepareRelease({ active: pin, previous: [invalid as Approval] }, fetcher),
    );
  }
  assert.equal(fetcher.mock.callCount(), 0);
});

test("require an exact archive digest before opening, then verify reviewed texts", async (t) => {
  const { pin, bytes } = fixture(t, "1.0.0");
  const plan = { active: pin, previous: [] };
  await assert.rejects(
    prepareRelease(plan, async () => new Response(null, { status: 404 })),
    /404/,
  );
  await assert.rejects(
    prepareRelease(plan, async () => new Response("not even gzip")),
    /digest/i,
  );
  for (const key of ["licenseSha256", "noticeSha256"] as const) {
    const rights = { ...pin.rights, [key]: "0".repeat(64) };
    await assert.rejects(
      prepareRelease(
        { ...plan, active: { ...pin, rights } },
        async () => new Response(bytes),
      ),
      /LICENSE|NOTICE/,
    );
  }
});

test("only Alpha 1 lacks a README; documentation is never staged for Pages", async (t) => {
  const old = fixture(t, "0.1.0-alpha.1", (f) => delete f["README.md"]);
  const next = fixture(t, "0.1.0-alpha.2");
  const release = await prepareRelease(
    { active: next.pin, previous: [old.pin] },
    async (url) => new Response(url === old.pin.url ? old.bytes : next.bytes),
  );
  for (const files of release.runtimes.values()) {
    assert(!files.has("README.md"));
    assert.equal(files.size, 6);
  }
  const missing = fixture(t, "0.1.0-alpha.2", (f) => delete f["README.md"]);
  await assert.rejects(
    prepareRelease(
      { active: missing.pin, previous: [] },
      async () => new Response(missing.bytes),
    ),
    /README/,
  );
});

test("reject extras, links, duplicates, missing members and incompatible or private contents", async (t) => {
  for (const item of [
    fixture(t, "1.0.0", (f) => (f["extra.js"] = "// extra")),
    fixture(t, "1.0.0", undefined, "duplicate"),
    fixture(t, "1.0.0", undefined, "link"),
    fixture(t, "1.0.0", (f) => delete f["index.d.ts"]),
    fixture(t, "1.0.0", (f) => (f["README.md"] = "")),
    fixture(t, "1.0.0", (f) => (f["worker.js"] = "")),
    fixture(
      t,
      "1.0.0",
      (f) => (f["index.js"] = "//# sourceMappingURL=index.js.map"),
    ),
    fixture(t, "1.0.0", (f) => (f.LICENSE = "Private local evaluation only")),
    ...[
      { private: true },
      { name: "another-engine" },
      { version: "1.0.1" },
      { license: "UNLICENSED" },
    ].map((change) =>
      fixture(t, "1.0.0", (f) => {
        f["package.json"] = JSON.stringify({
          ...JSON.parse(f["package.json"]),
          ...change,
        });
      }),
    ),
    ...["private", "2.0.0", "other-catalog", "55.2.0"].map((value, i) =>
      fixture(t, "1.0.0", (f) => {
        f["manifest.json"] = f["manifest.json"].replace(
          ["public", "1.0.0", "bike-share", "56.0.0"][i],
          value,
        );
      }),
    ),
  ]) {
    await assert.rejects(
      prepareRelease(
        { active: item.pin, previous: [] },
        async () => new Response(item.bytes),
      ),
    );
  }
});

test("Medium shop requires the private preview or an explicit v2 catalog approval", async (t) => {
  const version = "0.1.0-alpha.4.simulation.7";
  function catalog(isPrivate: boolean, id: string) {
    return fixture(t, version, (files) => {
      const manifest = JSON.parse(files["manifest.json"]);
      if (isPrivate) {
        files["package.json"] = JSON.stringify({
          ...JSON.parse(files["package.json"]),
          private: true,
        });
        delete manifest.distribution;
        delete manifest.version;
      }
      manifest.datasets.push({ id, version: "1" });
      files["manifest.json"] = JSON.stringify(manifest);
    });
  }
  const local = catalog(true, "medium-shop");
  assert.equal(
    loadQueryAssets(local.archive, local.pin.sha256).version,
    version,
  );
  const other = catalog(true, "other");
  assert.throws(() => loadQueryAssets(other.archive, other.pin.sha256));
  const candidate = catalog(false, "medium-shop");
  assert.throws(
    () =>
      verifyCandidate(candidate.bytes, {
        version,
        sha256: candidate.pin.sha256,
        licenseSha256: candidate.pin.rights.licenseSha256,
        noticeSha256: candidate.pin.rights.noticeSha256,
      }),
    /medium-shop/,
  );
  const pin = { ...candidate.pin, simulationInputs: 2 as const };
  const release = await prepareRelease(
    { active: pin, previous: [] },
    async () => new Response(candidate.bytes),
  );
  assert.equal(release.active, pin.sha256);
  await assert.rejects(
    prepareRelease(
      { active: { ...local.pin, simulationInputs: 2 }, previous: [] },
      async () => new Response(local.bytes),
    ),
    /Private npm package/,
  );
});

test("custom simulation authenticates inventory before reading only the fixed assets", async (t) => {
  const revision = "a".repeat(40);
  const files = new Map([
    [
      "custom-plans.js",
      Buffer.from("export const CustomPlanSimulation = () => null"),
    ],
    [
      "custom-plans.d.ts",
      Buffer.from("export interface CustomPlanSimulationProps {}"),
    ],
    ["LICENSE", Buffer.from("Apache License Version 2.0")],
    ["NOTICE", Buffer.from("Plan Simulator\nApache DataFusion")],
    ["REVISION", Buffer.from(`${revision}\n`)],
  ]);
  const sums = Buffer.from(
    [...files].map(([name, bytes]) => `${sha(bytes)}  ${name}\n`).join(""),
  );
  files.set("SHA256SUMS", sums);
  const inventory = sha(sums);
  const pin = {
    revision,
    inventory,
    tag: "test-only",
    rights: {
      approvedInventory: inventory,
      decision: "SYNTHETIC TEST ONLY",
      browserUseAndCaching: true,
      publicReleaseAndForks: true,
    },
  } as const;
  const get = t.mock.fn(async (url: string) =>
    files.get(url.split("/").at(-1)!)!,
  );
  await assert.rejects(
    prepareCustomPlans(
      {
        active: {
          ...pin,
          engineSha256: "b".repeat(64),
          planVizVersion: "0.0.0",
        },
        retained: [],
      },
      null,
      get,
    ),
    /v2 engine/,
  );
  await assert.rejects(
    prepareCustomPlans(
      { active: null, retained: [{ ...pin, tag: "../mutable" }] },
      null,
      get,
    ),
  );
  await assert.rejects(
    prepareCustomPlans(
      {
        active: null,
        retained: [
          {
            ...pin,
            rights: { ...pin.rights, approvedInventory: "c".repeat(64) },
          },
        ],
      },
      null,
      get,
    ),
  );
  assert.equal(get.mock.callCount(), 0);
  await assert.rejects(
    readCustomPlans({ ...pin, inventory: "d".repeat(64) }, get),
    /inventory mismatch/,
  );
  assert.equal(get.mock.callCount(), 1);
  const rollback = await prepareCustomPlans(
    { active: null, retained: [pin] },
    null,
    get,
  );
  const site = scratch(t);
  const sw = join(site, "sw.js");
  writeFileSync(sw, "/* worker */");
  mkdirSync(join(site, "assets"));
  stageCustomPlans(site, rollback);
  assert.throws(() => verifyCustomPlans(site, rollback, true));
  const panel = join(site, "assets", "CustomPlansPanel-abcdefgh.js");
  writeFileSync(panel, revision);
  verifyCustomPlans(site, rollback, true);
  assert.throws(() => verifyCustomPlans(site, rollback), /panels/);
  writeFileSync(sw, "assets/CustomPlansPanel-abcdefgh.js");
  assert.throws(() => verifyCustomPlans(site, rollback, true));
  writeFileSync(sw, "/* worker */");
  writeFileSync(panel, "unapproved");
  assert.throws(() => verifyCustomPlans(site, rollback, true), /Unapproved/);
  writeFileSync(panel, revision);
  writeFileSync(join(site, "custom-plans", revision, "NOTICE.txt"), "wrong");
  assert.throws(() => verifyCustomPlans(site, rollback, true), /NOTICE/);
  files.set("custom-plans.js", Buffer.from("changed"));
  await assert.rejects(readCustomPlans(pin, get), /file mismatch/);
  const extra = Buffer.concat([
    sums,
    Buffer.from(`${sha("x")}  ../other.js\n`),
  ]);
  files.set("SHA256SUMS", extra);
  await assert.rejects(
    readCustomPlans({ ...pin, inventory: sha(extra) }, get),
    /file mismatch/,
  );
  assert(
    !get.mock.calls.some((call) => call.arguments[0].includes("other.js")),
  );
});

test("the private preview accepts only a private npm package; release rejects it", async (t) => {
  const local = fixture(t, "1.0.0", (f) => {
    f["package.json"] = JSON.stringify({
      ...JSON.parse(f["package.json"]),
      private: true,
    });
    const manifest = JSON.parse(f["manifest.json"]);
    delete manifest.distribution;
    delete manifest.version;
    f["manifest.json"] = JSON.stringify(manifest);
  });
  await assert.rejects(
    prepareRelease(
      { active: local.pin, previous: [] },
      async () => new Response(local.bytes),
    ),
    /Private npm package/,
  );
  const { path, files } = loadQueryAssets(local.archive, local.pin.sha256);
  assert.equal(path, `query-engine/${local.pin.sha256}/`);
  assert.equal(files.get("worker.js")?.toString(), local.files["worker.js"]);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GITHUB_PAGES: "true",
    QUERY_ALPHA_PREVIEW: "true",
    QUERY_ARCHIVE: local.archive,
    QUERY_SHA256: local.pin.sha256,
  };
  // Otherwise Node treats this child as a recursive test run and silently
  // skips the preview checks with a successful exit code.
  delete env.NODE_TEST_CONTEXT;
  const preview = execFileSync(
    process.execPath,
    ["--test", "--test-reporter=tap", "tests/query-preview.test.ts"],
    { env, encoding: "utf8" },
  );
  assert.match(preview, /^ok \d+ - only the teaching catalog\b/m);
  const site = scratch(t);
  execFileSync(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "build",
      "--outDir",
      site,
      "--logLevel",
      "error",
    ],
    { env },
  );
  assert.match(
    readFileSync(join(site, path, "LICENSE.txt"), "utf8"),
    /Apache License/,
  );
  assert.doesNotMatch(
    readFileSync(join(site, "sw.js"), "utf8"),
    /query-engine\/|QueryPanel-/,
  );
  const other = fixture(t, "1.0.0");
  assert.throws(() => loadQueryAssets(other.archive, other.pin.sha256));
});

test("real Pages builds select the active digest, then disable the panel while retaining its assets", async (t) => {
  const item = fixture(t, "1.0.0");
  const digest = item.pin.sha256;
  const fetcher = async () => new Response(item.bytes);
  const release = await prepareRelease(
    { active: item.pin, previous: [] },
    fetcher,
  );
  const rollback = await prepareRelease(
    { active: null, previous: [item.pin] },
    fetcher,
  );
  const enabled = scratch(t);
  const disabled = scratch(t);
  await buildRelease(enabled, release);
  await buildRelease(disabled, rollback);
  assert.equal(browserTestMode(enabled, release), digest);
  assert.equal(browserTestMode(disabled, rollback), "disabled");
  // The same pin must work on the first rollout and subsequent host-only
  // updates as the two older Visualizer-only deployments age out.
  for (const hosts of [
    [disabled, disabled],
    [enabled, disabled],
    [enabled, enabled],
  ]) {
    retainHostAssets(enabled, { ...release, previous: [null, null] }, hosts);
  }
  assert.throws(() => browserTestMode(disabled, release), /active engine/i);
  assert.throws(() => browserTestMode(enabled, rollback), /panel/i);
  const panel = readdirSync(join(enabled, "assets")).find((name) =>
    /^QueryPanel-.*\.js$/.test(name),
  );
  assert(panel);
  const bytes = readFileSync(join(enabled, "assets", panel));
  assert(bytes.includes(`/plan-visualizer/query-engine/${digest}/`));
  assert(
    !readdirSync(join(disabled, "assets")).some((name) =>
      name.startsWith("QueryPanel-"),
    ),
  );
  for (const site of [enabled, disabled]) {
    const sw = readFileSync(join(site, "sw.js"), "utf8");
    assert.doesNotMatch(sw, /query-engine\/|QueryPanel-|plan_query_engine/);
    assert.match(sw, /"url":"notices\.html"/);
    assert.doesNotMatch(sw, /stopImmediatePropagation/);
    assert(!readFileSync(join(site, "index.html"), "utf8").includes(panel));
  }
  const before = readFileSync(join(disabled, "sw.js"));
  retainHostAssets(disabled, rollback, [enabled]);
  assert.deepEqual(readFileSync(join(disabled, "assets", panel)), bytes);
  assert.deepEqual(readFileSync(join(disabled, "sw.js")), before);
  verifySite(disabled, rollback);
  assert.throws(() => browserTestMode(disabled, rollback), /panel/i);
  writeFileSync(join(enabled, "query-engine", digest, "worker.js"), "changed");
  assert.throws(() => browserTestMode(enabled, release), /worker\.js/);
});

test("retain only matching host builds, never old runtimes or conflicting assets", async (t) => {
  const item = fixture(t, "1.0.0");
  const release = await prepareRelease(
    { active: null, previous: [null, item.pin] },
    async () => new Response(item.bytes),
  );
  function host() {
    const root = scratch(t);
    mkdirSync(join(root, "assets"));
    writeFileSync(join(root, "sw.js"), "/* worker */");
    return root;
  }
  const site = host();
  const recent = host();
  const older = host();
  stageRelease(site, release);
  const chunk = "index-abcdefgh.js";
  writeFileSync(join(site, "assets", chunk), "current");
  writeFileSync(join(recent, "assets", chunk), "conflicting");
  writeFileSync(
    join(older, "assets/QueryPanel-abcdefgh.js"),
    `/plan-visualizer/query-engine/${item.pin.sha256}/`,
  );
  writeFileSync(join(older, "index.html"), "old page");
  mkdirSync(join(older, "query-engine"));
  writeFileSync(join(older, "query-engine/unreviewed"), "never copy");
  assert.throws(() => retainHostAssets(site, release, [recent]), /count/i);
  assert.throws(
    () => retainHostAssets(site, release, [older, recent]),
    /slot/i,
  );
  const retain = () => retainHostAssets(site, release, [recent, older]);
  assert.throws(retain, /collision/i);
  writeFileSync(join(recent, "assets", chunk), "current");
  retain();
  verifySite(site, release);
  assert(!readdirSync(site).includes("index.html"));
  assert.equal(readFileSync(join(site, "assets", chunk), "utf8"), "current");
  symlinkSync(join("..", "sw.js"), join(older, "assets/link-abcdefgh.js"));
  assert.throws(retain, /link/i);
});

test("successive deployments, rollback and disable keep matching open-tab URLs and expire old pins", async (t) => {
  const a = fixture(t, "1.0.0");
  const b = fixture(t, "1.1.0");
  const c = fixture(t, "1.2.0");
  const all = [a, b, c];
  const fetcher = t.mock.fn(async (url: string) => {
    const item = all.find((x) => x.pin.url === url);
    assert(item);
    return new Response(item.bytes);
  });
  const history: (Approval | null)[] = [];
  for (const current of [a, b, c, b, null, null]) {
    const active = current?.pin ?? null;
    const plan = { active, previous: history.slice(0, 2) };
    const expected = new Set(
      [active, ...plan.previous].filter((p) => p !== null),
    );
    fetcher.mock.resetCalls();
    const release = await prepareRelease(plan, fetcher);
    assert.equal(fetcher.mock.callCount(), expected.size);
    assert.equal(release.active, active?.sha256 ?? null);
    const site = scratch(t);
    writeFileSync(join(site, "sw.js"), "/* unchanged service worker */");
    mkdirSync(join(site, "assets"));
    for (const pin of expected) {
      writeFileSync(
        join(site, "assets", `QueryPanel-${pin.version}.js`),
        `/plan-visualizer/query-engine/${pin.sha256}/index.js`,
      );
    }
    stageRelease(site, release);
    verifySite(site, release);
    assert.equal(
      readFileSync(join(site, "sw.js"), "utf8"),
      "/* unchanged service worker */",
    );
    const root = join(site, "query-engine");
    assert.deepEqual(
      readdirSync(root).sort(),
      [...expected].map((p) => p.sha256).sort(),
    );
    for (const { pin, files } of all) {
      if (!expected.has(pin)) continue;
      const dir = join(root, pin.sha256);
      assert.deepEqual(readdirSync(dir).sort(), [
        "LICENSE.txt",
        "NOTICE.txt",
        "index.js",
        "plan_query_engine.js",
        "plan_query_engine_bg.wasm",
        "worker.js",
      ]);
      for (const name of readdirSync(dir)) {
        const data = readFileSync(join(dir, name), "utf8").replace(
          /^\uFEFF/,
          "",
        );
        assert.equal(data, files[name.replace(".txt", "")]);
      }
    }
    history.unshift(active);
  }
});

test("Basic Operators require a reviewed bundle and roll back to the two-app host", async (t) => {
  // This fixture tests release checks without downloading real assets.
  const revision = "a".repeat(40);
  const code = `export const LESSONS = [{id:"datasource-exec",category:"basic-operators",label:"Scan"}];
    export const OperatorLesson = () => __SIMULATOR_BASE__;`;
  const files = new Map([
    ["lessons.js", Buffer.from(code)],
    ["plan_sim_datafusion.js", Buffer.from("export function run_sql() {}")],
    ["plan_sim_datafusion_bg.wasm", Buffer.from("\0asm\x01\0\0\0")],
    ["LICENSE.txt", Buffer.from("Synthetic license")],
    ["NOTICE.txt", Buffer.from("Apache DataFusion fixture")],
  ]);
  const { digest } = lessonBundle(revision, files);
  const pin = {
    revision,
    sha256: digest,
    rights: {
      decision: "Synthetic only",
      approvedSha256: digest,
      browserUseAndCaching: true,
      publicReleaseAndForks: true,
    },
  } as const;
  const fetcher = t.mock.fn(async (url: string) => {
    assert(
      url.startsWith(
        `https://github.com/NGA-TRAN/plan-simulator/releases/download/operators-${revision}/`,
      ),
    );
    return files.get(url.split("/").at(-1)!)!;
  });
  await assert.rejects(
    prepareSimulator(
      {
        active: { ...pin, rights: { ...pin.rights, decision: "" } },
        retained: [],
      },
      fetcher,
    ),
  );
  assert.equal(fetcher.mock.callCount(), 0);
  const enabled = await prepareSimulator(
    { active: pin, retained: [] },
    fetcher,
  );
  assert.deepEqual(
    fetcher.mock.calls.map(({ arguments: [url] }) => url.split("/").at(-1)),
    [...files.keys()],
  );
  assert.throws(() =>
    lessonBundle(revision, new Map(files).set("source.map", Buffer.from("{}"))),
  );
  for (const extra of [
    "join-agg-sort",
    "sourceMappingURL=private",
    "react-flow",
  ]) {
    assert.throws(() =>
      lessonBundle(
        revision,
        new Map(files).set("lessons.js", Buffer.from(code + extra)),
      ),
    );
  }
  await assert.rejects(
    prepareSimulator({ active: pin, retained: [] }, async (url) =>
      url.endsWith("LICENSE.txt") ? Buffer.from("Changed") : fetcher(url),
    ),
    /digest mismatch/,
  );
  const item = fixture(t, "1.0.0");
  const query = await prepareRelease(
    { active: item.pin, previous: [null] },
    async () => new Response(item.bytes),
  );
  const site = scratch(t);
  await buildRelease(site, query, enabled);
  const panel = readdirSync(join(site, "assets")).find((name) =>
    name.startsWith("SimulatorPanel-"),
  )!;
  assert(!readFileSync(join(site, "index.html"), "utf8").includes(panel));
  const js = readFileSync(join(site, "assets", panel), "utf8");
  assert.match(js, /Simulator notices/);
  assert.match(js, /Simulator license/);
  const rollback = await prepareSimulator(
    { active: null, retained: [pin] },
    fetcher,
  );
  const restored = scratch(t);
  await buildRelease(restored, query, rollback);
  assert(!readdirSync(join(restored, "assets")).includes(panel));
  retainHostAssets(restored, query, [site]);
  verifySimulator(restored, rollback, true);
  assert.throws(
    () => verifySimulator(restored, rollback),
    /Unexpected SimulatorPanel/,
  );
  writeFileSync(join(restored, "simulator", digest, "NOTICE.txt"), "different");
  assert.throws(() => verifySimulator(restored, rollback, true), /NOTICE/);
  writeFileSync(join(site, "sw.js"), `assets/${panel}`);
  assert.throws(() => verifySimulator(site, enabled));
});

test("Query Plans checks the sidecar and pinned archive before unpacking", async (t) => {
  const { pin, bytes } = fixture(t, "1.0.0");
  const get = t.mock.fn(async (url: string) =>
    url.endsWith(".sha256")
      ? Buffer.from(`${sha(bytes)}  query-plans-alpha.3.tar.gz\n`)
      : bytes,
  );
  await assert.rejects(prepareFullPlans(pin, get), /sidecar mismatch/);
  const [archive, sidecar] = get.mock.calls.map(({ arguments: [url] }) => url);
  assert.match(
    archive,
    /^https:\/\/github\.com\/NGA-TRAN\/plan-simulator\/releases\/download\/query-plans-[a-f0-9]{40}\/query-plans-alpha\.3\.tar\.gz$/,
  );
  assert.equal(sidecar, `${archive}.sha256`);
  assert.throws(
    () => verifyFullPlansArchive(Buffer.from("changed"), pin),
    /archive digest mismatch/,
  );
});

test("Query Plans checks notices, lazy panel revisions and offline exclusions after retention", (t) => {
  const site = scratch(t);
  const revision = "a".repeat(40);
  const old = "c".repeat(40);
  const plans = {
    revision,
    retained: [
      {
        revision: old,
        notices: new Map([["NOTICE.txt", Buffer.from("previous")]]),
      },
    ],
    engine: "b".repeat(64),
    code: "",
    lessons: [],
    testData: {},
    notices: new Map(
      ["LICENSE.txt", "NOTICE.txt", "SAMPLE_NOTICE.txt"].map((name) => [
        name,
        Buffer.from(name),
      ]),
    ),
  };
  const assets = join(site, "assets");
  mkdirSync(assets);
  const sw = join(site, "sw.js");
  writeFileSync(sw, "/* worker */");
  writeFileSync(join(assets, "FullPlansPanel-current.js"), revision);
  stageFullPlans(site, plans);
  const oldNotice = join(site, "full-plans", old, "NOTICE.txt");
  assert.equal(readFileSync(oldNotice, "utf8"), "previous");
  assert.throws(
    () => verifyFullPlans(site, plans, true),
    /Missing Query Plans/,
  );
  const retained = join(assets, "FullPlansPanel-retained.js");
  writeFileSync(retained, old);
  assert.throws(() => verifyFullPlans(site, plans), /panels/);
  verifyFullPlans(site, plans, true);
  writeFileSync(oldNotice, "wrong");
  assert.throws(() => verifyFullPlans(site, plans, true), /NOTICE/);
  writeFileSync(oldNotice, "previous");
  writeFileSync(retained, "unknown");
  assert.throws(() => verifyFullPlans(site, plans, true), /revision/);
  writeFileSync(retained, old);
  writeFileSync(sw, "assets/FullPlansPanel-current.js");
  assert.throws(() => verifyFullPlans(site, plans, true));
  writeFileSync(sw, "/* worker */");
  writeFileSync(
    join(site, "full-plans", revision, "SAMPLE_NOTICE.txt"),
    "wrong",
  );
  assert.throws(() => verifyFullPlans(site, plans, true), /SAMPLE_NOTICE/);
});

test("refuse contaminated builds and check the combined artifact again after host retention", async (t) => {
  const item = fixture(t, "1.0.0");
  const release = await prepareRelease(
    { active: null, previous: [item.pin] },
    async () => new Response(item.bytes),
  );
  const site = scratch(t);
  mkdirSync(join(site, "assets"));
  const sw = join(site, "sw.js");
  for (const precached of [
    "query-engine/digest/index.js",
    "assets/QueryPanel-bad.js",
  ]) {
    writeFileSync(sw, precached);
    assert.throws(() => stageRelease(site, release), /Workbox/);
  }
  writeFileSync(sw, "/* OK */");
  stageRelease(site, release);
  assert.throws(() => stageRelease(site, release));
  assert.throws(() => verifySite(site, release), /missing.*panel/i);
  const extra = join(site, "assets", "QueryPanel-old.js");
  writeFileSync(extra, `/plan-visualizer/query-engine/${"f".repeat(64)}/`);
  assert.throws(() => verifySite(site, release), /unapproved/i);
  writeFileSync(extra, `/plan-visualizer/query-engine/${item.pin.sha256}/`);
  writeFileSync(
    join(site, "query-engine", item.pin.sha256, "NOTICE.txt"),
    "wrong version",
  );
  assert.throws(() => verifySite(site, release), /NOTICE/);
});
