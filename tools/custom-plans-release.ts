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
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Plugin } from "vite";
import type { Approval } from "./query-archive.ts";
import { download, releases } from "./simulator-release.ts";

type Identity = { revision: string; inventory: string };
type Pin = Identity & {
  tag: string;
  rights: {
    decision: string;
    approvedInventory: string;
    browserUseAndCaching: true;
    publicReleaseAndForks: true;
  };
};
type Pins = {
  active: (Pin & { engineSha256: string; planVizVersion: string }) | null;
  retained: Pin[];
};

// Only reviewed, publicly downloadable releases belong here. The local
// candidate is deliberately not a fallback for a missing public release.
export function approvedCustomPlans(): Pins {
  return {
    active: {
      tag: "custom-plans-dab7f9ff075f9b3f090cf6a007a42b2092e917dd",
      revision: "dab7f9ff075f9b3f090cf6a007a42b2092e917dd",
      inventory:
        "b82913579712aae960da600a775fc8902c20479fabed997eeba43e2eb103c8c0",
      engineSha256:
        "3398d9be2cb1de706f37e458ee754a8721fadaf2781b248cb7ccc6848dc526ef",
      planVizVersion: "0.1.36",
      rights: {
        decision:
          "Apache-2.0; https://github.com/NGA-TRAN/plan-simulator/releases/tag/custom-plans-dab7f9ff075f9b3f090cf6a007a42b2092e917dd",
        approvedInventory:
          "b82913579712aae960da600a775fc8902c20479fabed997eeba43e2eb103c8c0",
        browserUseAndCaching: true,
        publicReleaseAndForks: true,
      },
    },
    retained: [],
  };
}

const members = [
  "custom-plans.js",
  "custom-plans.d.ts",
  "LICENSE",
  "NOTICE",
  "REVISION",
];
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

// The inventory authenticates file bytes, not filenames to read. Always
// construct paths from the fixed distribution contract, never from the input.
export async function readCustomPlans(
  { revision, inventory }: Identity,
  get: (name: string) => Promise<Buffer>,
) {
  assert.match(revision, /^[a-f0-9]{40}$/);
  const sums = await get("SHA256SUMS");
  assert.equal(sha(sums), inventory, "Custom Plans inventory mismatch");
  const files = new Map<string, Buffer>();
  let expected = "";
  for (const name of members) {
    const bytes = await get(name);
    assert(bytes.length && bytes.length <= 8 * 1024 * 1024, name);
    files.set(name, bytes);
    expected += `${sha(bytes)}  ${name}\n`;
  }
  assert(sums.equals(Buffer.from(expected)), "Custom Plans file mismatch");
  files.set("SHA256SUMS", sums);
  const text = (name: string) =>
    new TextDecoder("utf-8", { fatal: true }).decode(files.get(name));
  assert.equal(text("REVISION"), `${revision}\n`);
  assert.match(text("LICENSE"), /Apache License\s+Version 2\.0/);
  assert.match(text("NOTICE"), /Plan Simulator[\s\S]+Apache DataFusion/);
  assert.match(text("custom-plans.d.ts"), /CustomPlanSimulationProps/);
  const code = text("custom-plans.js");
  assert.match(code, /CustomPlanSimulation/);
  assert.doesNotMatch(
    code,
    /\.wasm\b|sourceMappingURL=|\/Users\/|\/home\/|\.local\/|plan-query-engine/,
  );
  return { revision, files, code };
}

type Bundle = Awaited<ReturnType<typeof readCustomPlans>>;
export type CustomPlans = { active: Bundle | null; retained: Bundle[] };

export async function prepareCustomPlans(
  pins: Pins,
  engine: Approval | null,
  get = download,
): Promise<CustomPlans> {
  const { active, retained } = pins;
  assert(retained.length <= 2);
  const revisions = new Set<string>();
  for (const pin of [active, ...retained]) {
    if (!pin) continue;
    assert.match(pin.tag, /^[\w][\w.-]*$/);
    assert.match(pin.revision, /^[a-f0-9]{40}$/);
    assert.match(pin.inventory, /^[a-f0-9]{64}$/);
    assert(!revisions.has(pin.revision), "Duplicate Custom Plans revision");
    revisions.add(pin.revision);
    assert(pin.rights?.decision.trim(), "Missing Custom Plans rights decision");
    assert.equal(pin.rights.approvedInventory, pin.inventory);
    assert.equal(pin.rights.browserUseAndCaching, true);
    assert.equal(pin.rights.publicReleaseAndForks, true);
  }
  if (active) {
    assert(engine?.simulationInputs === 2, "Expected a reviewed v2 engine");
    assert.equal(active.engineSha256, engine.sha256);
    const require = createRequire(import.meta.url);
    assert.equal(
      require("../package.json").dependencies["plan-viz"],
      active.planVizVersion,
    );
    assert.equal(
      require("plan-viz/package.json").version,
      active.planVizVersion,
    );
    require.resolve("plan-viz/parser");
  }
  const load = (pin: Pin) =>
    readCustomPlans(pin, (name) =>
      get(`${releases}/download/${pin.tag}/${name}`),
    );
  return {
    active: active && (await load(active)),
    retained: await Promise.all(retained.map(load)),
  };
}

export function customPlansPlugin(bundle: Bundle): Plugin {
  const id = "virtual:custom-plans";
  return {
    name: "verified-custom-plans",
    config: () => ({
      define: {
        __CUSTOM_PLANS_ENABLED__: true,
        __CUSTOM_PLANS_REVISION__: JSON.stringify(bundle.revision),
      },
    }),
    resolveId(source) {
      if (source === id) return `\0${id}`;
    },
    load(source) {
      if (source === `\0${id}`) return bundle.code;
    },
  };
}

const notices = ["LICENSE", "NOTICE"];
export function stageCustomPlans(site: string, plans: CustomPlans) {
  const root = join(site, "custom-plans");
  if (plans.active || plans.retained.length) mkdirSync(root);
  for (const bundle of [plans.active, ...plans.retained]) {
    if (!bundle) continue;
    const dir = join(root, bundle.revision);
    mkdirSync(dir);
    for (const name of notices)
      writeFileSync(join(dir, `${name}.txt`), bundle.files.get(name)!, {
        flag: "wx",
      });
  }
  verifyCustomPlans(site, plans);
}

export function verifyCustomPlans(
  site: string,
  plans: CustomPlans,
  afterRetention = false,
) {
  const root = join(site, "custom-plans");
  const active = plans.active ? [plans.active] : [];
  const bundles = [...active, ...plans.retained];
  if (!bundles.length)
    assert(!existsSync(root), "Unexpected Custom Plans files");
  else {
    assert(lstatSync(root).isDirectory());
    assert.deepEqual(
      readdirSync(root).sort(),
      bundles.map((b) => b.revision).sort(),
    );
  }
  for (const bundle of bundles) {
    const dir = join(root, bundle.revision);
    assert(lstatSync(dir).isDirectory());
    assert.deepEqual(
      readdirSync(dir).sort(),
      notices.map((name) => `${name}.txt`),
    );
    for (const name of notices) {
      const file = join(dir, `${name}.txt`);
      assert(
        lstatSync(file).isFile() &&
          readFileSync(file).equals(bundle.files.get(name)!),
        file,
      );
    }
  }
  assert.doesNotMatch(
    readFileSync(join(site, "sw.js"), "utf8"),
    /CustomPlansPanel-|custom-plans\//,
  );
  const assets = join(site, "assets");
  const panels = readdirSync(assets).filter((name) =>
    /^CustomPlansPanel-.*\.js$/.test(name),
  );
  if (!afterRetention)
    assert.equal(
      panels.length,
      active.length,
      "Unexpected Custom Plans panels",
    );
  const found = new Set<string>();
  for (const panel of panels) {
    const code = readFileSync(join(assets, panel), "utf8");
    const matches = bundles.filter((b) => code.includes(b.revision));
    assert.equal(matches.length, 1, "Unapproved Custom Plans panel");
    found.add(matches[0].revision);
  }
  assert.deepEqual(
    found,
    new Set((afterRetention ? bundles : active).map((b) => b.revision)),
  );
}
