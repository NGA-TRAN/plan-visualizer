import { request, type FullConfig } from "@playwright/test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { loadQueryAssets } from "../tools/query-preview";
import {
  alpha,
  customReview,
  customRevision,
  digest,
  fullPlansEnabled,
  preview,
  release,
  simulatorRevision,
  testSite,
} from "./query-mode";

export default async function verifyTestBuild(config: FullConfig) {
  // A hidden menu alone is insufficient: Pages publishes the whole directory,
  // and Workbox precaches JavaScript and WASM. The existing zstd decoder is OK.
  const localOnly =
    /query-engine\/|plan_query_engine|plan_\w+_datafusion|QueryPanel|Query Engine \(Alpha\)|tpch-0\.001|\.arrow$/;
  const entries = await readdir(testSite, {
    recursive: true,
    withFileTypes: true,
  });
  const files = entries
    .filter((e) => e.isFile())
    .map((e) =>
      relative(testSite, join(e.parentPath, e.name)).split(sep).join("/"),
    );
  if (preview) {
    const bundle = loadQueryAssets(
      process.env.QUERY_ARCHIVE,
      process.env.QUERY_SHA256,
    );
    assert.deepEqual(
      files.filter((f) => f.startsWith("query-engine/")).sort(),
      Array.from(bundle.files.keys(), (name) => bundle.path + name).sort(),
    );
    for (const [name, expected] of Array.from(bundle.files)) {
      assert.ok(
        (await readFile(join(testSite, bundle.path, name))).equals(expected),
        `Changed ${name}`,
      );
    }
  }
  if (alpha) {
    assert.ok(
      files.some((f) => /QueryPanel-.*\.js$/.test(f)),
      "Missing lazy Query Engine panel",
    );
  }
  assert.equal(
    files.filter((f) => /^assets\/SimulatorPanel-[\w-]+\.js$/.test(f)).length,
    simulatorRevision ? 1 : 0,
  );
  assert.equal(
    files.filter((f) => /^assets\/FullPlansPanel-[\w-]+\.js$/.test(f)).length,
    fullPlansEnabled ? 1 : 0,
  );
  assert.equal(
    files.filter((f) => /^assets\/CustomPlansPanel-[\w-]+\.js$/.test(f)).length,
    customReview ? 1 : 0,
  );
  // The release verifier separately checks retained notices for older tabs.
  if (customRevision) {
    for (const name of ["LICENSE", "NOTICE"])
      assert(files.includes(`custom-plans/${customRevision}/${name}.txt`));
  } else if (!release) {
    assert(!files.some((file) => file.startsWith("custom-plans/")));
  }
  for (const file of files) {
    const contents = /\.(js|html)$/.test(file)
      ? await readFile(join(testSite, file), "utf8")
      : "";
    // A v2 runtime retained for an older tab still contains the resolver.
    // It is verified byte-for-byte by the release tool, not part of this UI.
    const historicalEngine =
      release &&
      file.startsWith("query-engine/") &&
      !file.startsWith(`query-engine/${digest}/`);
    if ((!customReview && !historicalEngine) || file === "sw.js") {
      assert.doesNotMatch(
        contents,
        /CustomPlansPanel-|Custom Plans|resolveSimulationInputs|parsePhysicalPlanStrict|Simulate plan|view=custom|Open plan lesson|New plan in Query Engine/,
        `Unexpected experimental simulation in ${file}`,
      );
    }
    if (!fullPlansEnabled || file === "sw.js") {
      assert.doesNotMatch(
        contents,
        /FullPlansPanel-|fullPlans-|contract-probe|bike-share-hourly-peak|Simulate sample plan/,
      );
    }
    const simulator =
      simulatorRevision && file !== "sw.js"
        ? /build\/simulator\/|src\/features\/simulator\/|\.map$|__SIMULATOR_BASE__/
        : /SimulatorPanel|plan_sim_datafusion|build\/simulator\/|tool=simulator|Plan Simulator|plan-sim(?:ulator)?\b/;
    // Only verified runtimes can be retained for old tabs on rollback.
    if (release && file.startsWith("simulator/")) {
      assert.match(
        file,
        /^simulator\/[a-f0-9]{64}\/(?:LICENSE\.txt|NOTICE\.txt|datafusion\/plan_sim_datafusion(?:\.js|_bg\.wasm))$/,
      );
      continue;
    }
    if (simulator.test(file) || simulator.test(contents)) {
      throw new Error(`Unexpected local Simulator in production: ${file}`);
    }
    // A rollback keeps the previous verified runtimes for open tabs, but
    // the current UI, bundles and service worker must still be engine-free.
    const retained = release === "disabled" && file.startsWith("query-engine/");
    const forbidden =
      (alpha || retained) && file !== "sw.js"
        ? /tpch-0\.001|query_ipc|\.arrow$|\.bin$/
        : localOnly;
    if (forbidden.test(file) || forbidden.test(contents)) {
      throw new Error(`Unexpected local Query Engine in production: ${file}`);
    }
  }
  const baseURL = config.projects[0].use.baseURL;
  if (!baseURL) throw new Error("The test preview must have a baseURL.");

  const base = new URL(baseURL).pathname;
  const buildCommand =
    base === "/plan-visualizer/"
      ? "GITHUB_PAGES=true npm run build"
      : "npm run build (with GITHUB_PAGES unset)";
  const context = await request.newContext();
  try {
    const response = await context.get(baseURL);
    const html = await response.text();
    const scripts = html.match(/<script\b[^>]*>/gi) ?? [];
    const entry = scripts
      .find((script) => /\btype=["']module["']/i.test(script))
      ?.match(/\bsrc=["']([^"']+)["']/i)?.[1];

    if (!response.ok() || !entry?.startsWith(`${base}assets/`)) {
      throw new Error(
        `The preview build does not match the test base path ${base}. ` +
          `Found module entry: ${entry ?? "none"}.\n` +
          `Run ${buildCommand}, then rerun the tests with the same GITHUB_PAGES setting. ` +
          "Do not rebuild dist or run another suite while these tests are running.",
      );
    }
  } finally {
    await context.dispose();
  }
}
