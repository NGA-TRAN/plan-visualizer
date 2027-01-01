import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import {
  dataFusionVersion,
  unpackUstar,
  type Approval,
} from "./query-archive.ts";
import { download, releases } from "./simulator-release.ts";

const manifest = "full-plans.manifest.json";
const commonMembers = [
  "LICENSE",
  "NOTICE",
  "REVISION",
  "full-plans.js",
  "full-plans.d.ts",
  manifest,
];
const profiles = {
  "hourly-peak": {
    id: "hourly-peak-df56-v2",
    optimizer: { subset_repartition_threshold: 0 },
  },
  "hourly-peak-join": {
    id: "hourly-peak-join-df56-v1",
    optimizer: { hash_join_single_partition_threshold: 0 },
  },
};
type Preset = keyof typeof profiles;
type Pin = {
  revision: string;
  name: string;
  archiveSha: string;
  sumsSha: string;
  presets: Preset[];
};

// Apache-2.0, including the Bike share samples. Only the active release
// supplies lessons and code. Older tabs still link to their own notices.
const active: Pin = {
  revision: "f3686b2f196c61136f0723db50ffd3c424cfa115",
  name: "query-plans-alpha.3",
  archiveSha:
    "ab00793ec4794c4d2273f8372a10f6c0511e20ddba169d7a7c9e0fb388fe1c99",
  sumsSha: "2e3c1c365b20f89056053f35642a956c56b0daf8e4eaa900750c7086da089ff6",
  presets: ["hourly-peak", "hourly-peak-join"],
};
const previous: Pin[] = [
  {
    revision: "b6937afb440e28f475885fbefc625e19882d8cff",
    name: "query-plans-alpha.2",
    archiveSha:
      "e220425fd805c48bc1b1195b1f16ae5838ad2b0612947c54269815f9bc21806b",
    sumsSha: "59202c40f4ecfe552885217f2eff8246b4d490e853c9b3a5b5aec72b31953b86",
    presets: ["hourly-peak", "hourly-peak-join"],
  },
  {
    revision: "a785f33414df5e2a61990d11cb57084c6b87d969",
    name: "query-plans-alpha.1",
    archiveSha:
      "dcfa600c6ba599cacc5df0968562cb5374effcac59dcc5d972ee11e6bd4657d5",
    sumsSha: "20869007ae9a9a9cfa03fb13c95d0ade8df59305ac23db9e3d46515e4f73fd6a",
    presets: ["hourly-peak"],
  },
];

function bundleMembers(presets: Preset[]) {
  return [
    ...commonMembers,
    ...presets.flatMap((preset) =>
      ["original.txt", "ranges.txt", "result.json"].map(
        (file) => `evidence/${preset}/${file}`,
      ),
    ),
  ];
}
const sha = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");

export async function prepareFullPlans(engine: Approval, get = download) {
  const current = await load(active, engine, get);
  const retained = await Promise.all(
    previous.map(async (pin) => {
      const { revision, notices } = await load(pin, engine, get);
      return { revision, notices };
    }),
  );
  return { ...current, retained };
}

async function load(pin: Pin, engine: Approval, get: typeof download) {
  const { revision, name, archiveSha } = pin;
  const url = `${releases}/download/query-plans-${revision}/${name}.tar.gz`;
  const [archive, sidecar] = await Promise.all([
    get(url),
    get(`${url}.sha256`),
  ]);
  assert.equal(
    sidecar.toString().trimEnd(),
    `${archiveSha}  ${name}.tar.gz`,
    "Query Plans sidecar mismatch",
  );
  return verifyFullPlansArchive(archive, engine, pin);
}

export function verifyFullPlansArchive(
  archive: Buffer,
  engine: Approval,
  pin = active,
) {
  const { archiveSha, name, presets } = pin;
  assert.equal(sha(archive), archiveSha, "Query Plans archive digest mismatch");
  const files = unpackUstar(
    archive,
    `${name}/`,
    [
      "RELEASE.md",
      "release.json",
      "SHA256SUMS",
      "SAMPLE_NOTICE.txt",
      "bundle/SHA256SUMS",
      ...bundleMembers(presets).map((file) => `bundle/${file}`),
    ],
    2 * 1024 * 1024,
  );
  return verifyFullPlansFiles(files, engine, pin);
}

// The local rehearsal supplies an independently checked file map, never
// an override for the Pages archive, its pins or its allowed member list.
export function verifyFullPlansFiles(
  files: Map<string, Buffer>,
  engine: Approval,
  {
    revision,
    sumsSha,
    presets,
  }: { revision: string; sumsSha: string; presets: Preset[] },
) {
  const bundle = (file: string) => files.get(`bundle/${file}`)!;
  const sums = bundle("SHA256SUMS");
  assert.equal(sha(sums), sumsSha, "Query Plans checksum list mismatch");
  const remaining = new Set(bundleMembers(presets));
  for (const line of sums.toString().trimEnd().split("\n")) {
    const [digest, file] = line.split("  ");
    assert(remaining.delete(file), `Unexpected checksum: ${file}`);
    assert.equal(sha(bundle(file)), digest, file);
  }
  assert.equal(remaining.size, 0);
  assert.equal(bundle("REVISION").toString().trim(), revision);
  const code = bundle("full-plans.js").toString();
  assert.match(code, /FullPlanLesson/);
  assert.doesNotMatch(
    code,
    /\.wasm\b|sourceMappingURL=|\/Users\/|\/home\/|\.local\//,
  );
  const { schemaVersion, embeddingApiVersion, lessons } = JSON.parse(
    bundle(manifest).toString(),
  );
  assert.equal(schemaVersion, 1);
  assert.equal(embeddingApiVersion, 1);
  assert.equal(lessons.length, presets.length);
  for (const preset of presets) {
    const lesson = lessons.find(
      (item: { presetId: string }) => item.presetId === preset,
    );
    assert(lesson, `Missing preset ${preset}`);
    assert.equal(lesson.id, `bike-share-${preset}`);
    assert(lesson.label.trim());
    assert.equal(lesson.sampleVersion, 1);
    assert.deepEqual(lesson.dataset, { id: "bike-share", version: "1" });
    assert.equal(lesson.rideCount, 81920);
    assert.equal(lesson.defaultLayout, "ranges");
    assert.deepEqual(lesson.settingsProfile, {
      ...profiles[preset],
      targetPartitions: 4,
      batchSize: 1024,
      previewRows: 50,
    });
    const { provenance, sql } = lesson;
    assert.equal(provenance.package, "plan-query-engine");
    assert.equal(provenance.runtime, "browser-wasm");
    assert.equal(provenance.action, "run");
    assert.equal(provenance.packageSha256, engine.sha256);
    assert.equal(provenance.packageVersion, engine.version);
    assert.equal(provenance.dataFusionVersion, dataFusionVersion);
    assert.equal(provenance.queryApiVersion, 1);
    assert.equal(sha(sql.text), sql.sha256);
    assert.equal(Buffer.byteLength(sql.text), sql.bytes);
    assert.equal(lesson.layouts.length, 2);
    for (const id of ["original", "ranges"]) {
      const layout = lesson.layouts.find(
        (item: { id: string }) => item.id === id,
      );
      assert.equal(layout?.rangeLayout, id === "ranges");
      assert.equal(layout.physicalPlan, `evidence/${preset}/${id}.txt`);
      assert.equal(sha(bundle(layout.physicalPlan)), layout.physicalPlanSha256);
    }
    assert.equal(lesson.result, `evidence/${preset}/result.json`);
    assert.equal(sha(bundle(lesson.result)), lesson.resultSha256);
  }

  const notices = new Map([
    ["LICENSE.txt", bundle("LICENSE")],
    ["NOTICE.txt", bundle("NOTICE")],
    ["SAMPLE_NOTICE.txt", files.get("SAMPLE_NOTICE.txt")!],
  ]);
  // Pass the native evidence only to Playwright, never to the shipped site.
  const testData = Object.fromEntries(
    [...files]
      .filter(
        ([file]) =>
          file === "SAMPLE_NOTICE.txt" ||
          (file.startsWith("bundle/") &&
            !file.endsWith(".js") &&
            !file.endsWith(".ts")),
      )
      .map(([file, bytes]) => [
        file.replace(/^bundle\//, ""),
        bytes.toString(),
      ]),
  );
  return { revision, lessons, code, notices, testData, engine: engine.sha256 };
}

type Bundle = ReturnType<typeof verifyFullPlansArchive>;
export type FullPlans = Bundle & {
  retained?: Pick<Bundle, "revision" | "notices">[];
};

export function fullPlansPlugin(plans: FullPlans, site: string): Plugin {
  if (plans.revision !== active.revision)
    assert.equal(site, "build/full-plans-review/site");
  const id = "virtual:full-plans";
  return {
    name: "approved-query-plans",
    config: () => ({
      define: {
        __FULL_PLANS_ENABLED__: true,
        __FULL_PLANS_REVISION__: JSON.stringify(plans.revision),
        __FULL_PLAN_CATALOG__: JSON.stringify(plans.lessons),
      },
    }),
    resolveId(source) {
      if (source === id) return `\0${id}`;
    },
    load(source) {
      if (source === `\0${id}`) return plans.code;
    },
  };
}

export function stageFullPlans(site: string, plans: FullPlans) {
  const root = join(site, "full-plans");
  mkdirSync(root);
  for (const { revision, notices } of [plans, ...(plans.retained ?? [])]) {
    mkdirSync(join(root, revision));
    for (const [file, bytes] of notices)
      writeFileSync(join(root, revision, file), bytes, { flag: "wx" });
  }
  verifyFullPlans(site, plans);
}

export function verifyFullPlans(
  site: string,
  plans: FullPlans,
  retained = false,
) {
  const root = join(site, "full-plans");
  assert(lstatSync(root).isDirectory());
  const bundles = [plans, ...(plans.retained ?? [])];
  const revisions = bundles.map((bundle) => bundle.revision);
  assert.deepEqual(readdirSync(root).sort(), [...revisions].sort());
  for (const { revision, notices } of bundles) {
    const dir = join(root, revision);
    assert(lstatSync(dir).isDirectory());
    assert.deepEqual(readdirSync(dir).sort(), [...notices.keys()].sort());
    for (const [file, bytes] of notices) {
      const path = join(dir, file);
      assert(
        lstatSync(path).isFile() && readFileSync(path).equals(bytes),
        file,
      );
    }
  }
  assert.doesNotMatch(
    readFileSync(join(site, "sw.js"), "utf8"),
    /FullPlansPanel-|fullPlans-|full-plans\//,
  );
  const assets = join(site, "assets");
  const panels = readdirSync(assets).filter((file) =>
    /^FullPlansPanel-.*\.js$/.test(file),
  );
  assert(
    panels.length && (retained || panels.length === 1),
    "Unexpected Query Plans panels",
  );
  const expected = retained ? revisions : [plans.revision];
  const found = new Set<string>();
  for (const panel of panels) {
    const code = readFileSync(join(assets, panel), "utf8");
    const matches = revisions.filter((revision) => code.includes(revision));
    assert(
      matches.length === 1 && expected.includes(matches[0]),
      "Unapproved Query Plans revision",
    );
    found.add(matches[0]);
  }
  assert.deepEqual(found, new Set(expected), "Missing Query Plans revision");
}
