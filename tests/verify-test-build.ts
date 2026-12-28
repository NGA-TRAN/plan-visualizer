import { request, type FullConfig } from "@playwright/test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { loadQueryAssets } from "../tools/query-preview";
import { alpha, preview, release } from "./query-mode";

export default async function verifyTestBuild(config: FullConfig) {
  // A hidden menu alone is insufficient: Pages publishes the whole directory,
  // and Workbox precaches JavaScript and WASM. The existing zstd decoder is OK.
  const localOnly =
    /query-engine\/|plan_query_engine|plan_\w+_datafusion|QueryPanel|Query Engine \(Alpha\)|tpch-0\.001|\.arrow$/;
  const entries = await readdir("dist", {
    recursive: true,
    withFileTypes: true,
  });
  const files = entries
    .filter((e) => e.isFile())
    .map((e) =>
      relative("dist", join(e.parentPath, e.name)).split(sep).join("/"),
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
        (await readFile(join("dist", bundle.path, name))).equals(expected),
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
  for (const file of files) {
    // A rollback keeps the previous verified runtimes for open tabs, but
    // the current UI, bundles and service worker must still be engine-free.
    const retained = release === "disabled" && file.startsWith("query-engine/");
    const forbidden =
      (alpha || retained) && file !== "sw.js"
        ? /tpch-0\.001|query_ipc|\.arrow$|\.bin$/
        : localOnly;
    if (
      forbidden.test(file) ||
      (/\.(js|html)$/.test(file) &&
        forbidden.test(await readFile(join("dist", file), "utf8")))
    ) {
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
