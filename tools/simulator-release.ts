import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

// Only these individual browser assets may be published. No checkout, npm
// package, demo, raw source, source map, declarations or build directory.
export const lessonFiles = [
  "lessons.js",
  "plan_sim_datafusion.js",
  "plan_sim_datafusion_bg.wasm",
];
const publicFiles = [...lessonFiles, "LICENSE.txt", "NOTICE.txt"];
type Approval = {
  revision: string;
  sha256: string;
  rights: {
    decision: string;
    approvedSha256: string;
    browserUseAndCaching: true;
    publicReleaseAndForks: true;
  };
};
type Pins = { active: Approval | null; retained: Approval[] };

export const releases = "https://github.com/NGA-TRAN/plan-simulator/releases";

// Set only after review of the exact bytes, provenance and distribution rights.
// Retain additional versions used by the previous two successful hosts.
export function approvedSimulator(): Pins {
  const revision = "2ad8efbcdd586d43cc981c592f29f1ccd6b6a18a";
  const alpha2 = "c1835bbe06494d1fce1a38d932869a51d7fcf411";
  const alpha1 = "3f431a80a50b5236be4bcd6c4cdabdc256f222be";
  return {
    active: {
      revision,
      sha256:
        "433d1ce4b267fcf6b43986db52ff7bd2fcb67de161ae07c760aeec65680cad1e",
      rights: {
        decision: `Apache-2.0, Basic Operators Alpha 3; ${releases}/tag/operators-${revision}`,
        approvedSha256:
          "433d1ce4b267fcf6b43986db52ff7bd2fcb67de161ae07c760aeec65680cad1e",
        browserUseAndCaching: true,
        publicReleaseAndForks: true,
      },
    },
    retained: [
      {
        revision: alpha2,
        sha256:
          "bc76b08427d317530cd743cb5098fd514d27de872368d5262c7ec475500ae619",
        rights: {
          decision: `Apache-2.0, Basic Operators Alpha 2; ${releases}/tag/operators-${alpha2}`,
          approvedSha256:
            "bc76b08427d317530cd743cb5098fd514d27de872368d5262c7ec475500ae619",
          browserUseAndCaching: true,
          publicReleaseAndForks: true,
        },
      },
      {
        revision: alpha1,
        sha256:
          "f98fb8099d0c10c3f31884e87d5cfede4a2336c554506279421e8216fc57b3aa",
        rights: {
          decision: `Apache-2.0, Basic Operators Alpha 1; ${releases}/tag/operators-${alpha1}`,
          approvedSha256:
            "f98fb8099d0c10c3f31884e87d5cfede4a2336c554506279421e8216fc57b3aa",
          browserUseAndCaching: true,
          publicReleaseAndForks: true,
        },
      },
    ],
  };
}

export function lessonBundle(
  revision: string,
  files: Map<string, Buffer>,
  review = false,
) {
  assert.match(revision, /^[0-9a-f]{40}$/);
  const names = review ? lessonFiles : publicFiles;
  assert.deepEqual([...files.keys()].sort(), [...names].sort());
  const hash = createHash("sha256").update(revision);
  for (const name of names) {
    const bytes = files.get(name)!;
    assert(bytes.length > 0 && bytes.length <= 64 * 1024 * 1024, name);
    hash.update(createHash("sha256").update(bytes).digest());
    assert(
      !bytes.includes("/Users/") &&
        !bytes.includes("/home/") &&
        !bytes.includes("sourceMappingURL="),
      `Private path or mapping in ${name}`,
    );
  }
  const code = files.get("lessons.js")!.toString();
  assert.match(code, /__SIMULATOR_BASE__/);
  assert.match(code, /basic-operators/);
  assert.doesNotMatch(
    code,
    /join-agg-sort|filter-agg-sort|join-project|react-flow|@xyflow|PlanPlayback|recordQuery|build\/simulator/,
  );
  assert.match(files.get("plan_sim_datafusion.js")!.toString(), /run_sql/);
  assert(
    files
      .get("plan_sim_datafusion_bg.wasm")!
      .subarray(0, 4)
      .equals(Buffer.from("\0asm")),
  );
  if (!review) {
    assert(files.get("LICENSE.txt")!.toString().trim());
    assert.match(files.get("NOTICE.txt")!.toString(), /Apache DataFusion/);
  }
  const digest = hash.digest("hex");
  const base = `/plan-visualizer/simulator/${digest}/`;
  return { revision, files, digest, base, review };
}

type Bundle = ReturnType<typeof lessonBundle>;
export type Simulator = { active: Bundle | null; retained: Bundle[] };

export async function download(url: string) {
  // Public release assets redirect to GitHub's asset CDN. Never use a token.
  const response = await fetch(url, {
    credentials: "omit",
    signal: AbortSignal.timeout(120_000),
  });
  assert(response.ok && response.body, `Simulator HTTP ${response.status}`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    assert(size <= 64 * 1024 * 1024, "Simulator file too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function prepareSimulator(
  pins: Pins,
  get = download,
): Promise<Simulator> {
  assert(pins.retained.length <= 2);
  const revisions = new Set<string>();
  for (const pin of [pins.active, ...pins.retained]) {
    if (!pin) continue;
    assert.match(pin.revision, /^[a-f0-9]{40}$/);
    assert(!revisions.has(pin.revision), "Duplicate simulator revision");
    revisions.add(pin.revision);
    assert.match(pin.sha256, /^[a-f0-9]{64}$/);
    assert(pin.rights?.decision.trim(), "Missing Simulator rights decision");
    assert.equal(pin.rights.approvedSha256, pin.sha256);
    assert.equal(pin.rights.browserUseAndCaching, true);
    assert.equal(pin.rights.publicReleaseAndForks, true);
  }
  async function load(pin: Approval) {
    const url = `${releases}/download/operators-${pin.revision}/`;
    const files = new Map<string, Buffer>();
    for (const name of publicFiles) files.set(name, await get(url + name));
    const bundle = lessonBundle(pin.revision, files);
    assert.equal(bundle.digest, pin.sha256, "Simulator digest mismatch");
    return bundle;
  }
  return {
    active: pins.active && (await load(pins.active)),
    retained: await Promise.all(pins.retained.map(load)),
  };
}

// Roll the reviewed module into the lazy panel with the host's React. Only
// the programmatic Pages build provides this module; dev uses local staging.
export function lessonPlugin(bundle: Bundle): Plugin {
  const id = "virtual:simulator-lessons";
  return {
    name: "approved-basic-operators",
    resolveId(name) {
      if (name === id) return `\0${id}`;
    },
    load(name) {
      if (name !== `\0${id}`) return;
      return `const __SIMULATOR_BASE__ = ${JSON.stringify(bundle.base)};
        export const revision = ${JSON.stringify(bundle.revision.slice(0, 7))};
        ${bundle.files.get("lessons.js")!.toString()}`;
    },
  };
}

function runtime(bundle: Bundle) {
  return [...bundle.files]
    .filter(([name]) => name !== "lessons.js")
    .map(
      ([name, bytes]) =>
        [name.endsWith(".txt") ? name : `datafusion/${name}`, bytes] as const,
    );
}

export function stageSimulator(site: string, simulator: Simulator) {
  const root = join(site, "simulator");
  if (simulator.active || simulator.retained.length) mkdirSync(root);
  for (const bundle of [simulator.active, ...simulator.retained]) {
    if (!bundle) continue;
    if (bundle.review) assert.equal(site, "build/simulator-review/site");
    const dir = join(root, bundle.digest);
    mkdirSync(join(dir, "datafusion"), { recursive: true });
    for (const [name, bytes] of runtime(bundle)) {
      writeFileSync(join(dir, name), bytes, { flag: "wx" });
    }
  }
  verifySimulator(site, simulator);
}

export function verifySimulator(
  site: string,
  simulator: Simulator,
  afterRetention = false,
) {
  const root = join(site, "simulator");
  const bundles = simulator.active
    ? [simulator.active, ...simulator.retained]
    : simulator.retained;
  const expected = new Map<string, Buffer>();
  for (const bundle of bundles) {
    for (const [name, bytes] of runtime(bundle))
      expected.set(join(bundle.digest, name), bytes);
  }
  if (expected.size) assert(lstatSync(root).isDirectory());
  if (existsSync(root)) {
    assert(expected.size, "Unexpected simulator directory");
    for (const entry of readdirSync(root, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (entry.isDirectory()) continue;
      const path = join(entry.parentPath, entry.name);
      const key = path.slice(root.length + 1);
      assert(
        entry.isFile() &&
          expected.has(key) &&
          readFileSync(path).equals(expected.get(key)!),
        `Unexpected simulator asset: ${key}`,
      );
      expected.delete(key);
    }
  }
  assert.equal(expected.size, 0, "Missing simulator assets");
  assert.doesNotMatch(
    readFileSync(join(site, "sw.js"), "utf8"),
    /SimulatorPanel-|plan_sim_datafusion|simulator\//,
  );
  const panels = new Set<string>();
  const allowed = afterRetention
    ? bundles
    : simulator.active
      ? [simulator.active]
      : [];
  const assets = join(site, "assets");
  for (const name of readdirSync(assets).filter((n) => n.endsWith(".js"))) {
    const code = readFileSync(join(assets, name), "utf8");
    assert.doesNotMatch(
      code,
      /build\/simulator\/|src\/features\/simulator\/|__SIMULATOR_BASE__/,
    );
    if (!name.startsWith("SimulatorPanel-")) {
      assert.doesNotMatch(code, /plan_sim_datafusion|basic-operators/);
      continue;
    }
    const references = new Set(
      [...code.matchAll(/\/plan-visualizer\/simulator\/([^/]+)\//g)].map(
        (match) => match[1],
      ),
    );
    const bundle = allowed.find((item) => references.has(item.digest));
    assert(bundle && references.size === 1, "Unexpected SimulatorPanel");
    assert.match(code, /basic-operators/);
    panels.add(bundle.digest);
  }
  assert.deepEqual(
    panels,
    new Set(allowed.map((b) => b.digest)),
    "Missing SimulatorPanel",
  );
}
