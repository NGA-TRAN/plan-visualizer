// Local review only. Compile a trusted, immutable snapshot without checking
// out a branch, running the demo or putting private files in the host tree.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { build } from "vite";
import { lessonBundle } from "./simulator-release.ts";

const [, , checkout, ref] = process.argv;
assert(checkout && /^[a-f0-9]{7,40}$/.test(ref), "Expected CHECKOUT COMMIT");
const git = (...args) =>
  execFileSync("git", args, {
    cwd: checkout,
    maxBuffer: 32 * 1024 * 1024,
  });
const revision = git("rev-parse", "--verify", `${ref}^{commit}`)
  .toString()
  .trim();
const scratch = resolve("build/simulator-review");
mkdirSync(scratch, { recursive: true });
const root = mkdtempSync(`${scratch}/snapshot-`);
const output = resolve(scratch, revision, "bundle");
try {
  execFileSync("tar", ["-xf", "-", "-C", root], {
    input: git("archive", revision, "src", "datafusion-wasm"),
  });
  // wasm-bindgen also generates declarations. Only the two runtime files
  // belong with the lesson module, never the entire compiler output.
  const bindings = resolve(root, "bindings");
  execFileSync("sh", ["datafusion-wasm/build.sh"], {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      CARGO_TARGET_DIR: resolve(scratch, "target"),
      DATAFUSION_WASM_OUT_DIR: bindings,
      // Preserve the target cfg from .cargo/config.toml when adding flags.
      CARGO_ENCODED_RUSTFLAGS: [
        "--cfg",
        'getrandom_backend="wasm_js"',
        `--remap-path-prefix=${homedir()}=/build`,
        `--remap-path-prefix=${scratch}=/simulator`,
      ].join("\x1f"),
    },
  });

  // The private surface imports its demo siblings. Keep them outside the
  // graph; fail if the lesson entry ever needs any of their exports.
  const result = await build({
    root,
    publicDir: false,
    configFile: false,
    envFile: false,
    define: { "import.meta.env.BASE_URL": "__SIMULATOR_BASE__" },
    esbuild: { jsx: "automatic" },
    plugins: [
      {
        name: "basic-operators-only",
        enforce: "pre",
        resolveId(id, importer) {
          if (!importer?.endsWith("/embed/localWorkspace.tsx")) return;
          if (id === "../ui/plan/plan.css?inline") return "\0no-plan-css";
          if (id === "../ui/plan/PlanPlayback.tsx" || id === "./samples.ts") {
            return { id, external: true, moduleSideEffects: false };
          }
        },
        load(id) {
          if (id === "\0no-plan-css") return 'export default "";';
        },
      },
    ],
    build: {
      write: false,
      sourcemap: false,
      minify: "esbuild",
      rollupOptions: {
        input: resolve(root, "src/embed/localLessons.tsx"),
        preserveEntrySignatures: "strict",
        // The unused demo joinSql reads samplePlans[0].sql at module scope.
        treeshake: { propertyReadSideEffects: false },
        external: /^react(?:-dom)?(?:\/|$)/,
        output: { format: "es", inlineDynamicImports: true },
      },
    },
  });
  const [chunk] = result.output;
  assert.equal(result.output.length, 1);
  assert.equal(chunk.type, "chunk");
  assert.deepEqual(chunk.exports.sort(), ["LESSONS", "OperatorLesson"]);
  assert.deepEqual(chunk.imports.sort(), [
    "react",
    "react-dom",
    "react/jsx-runtime",
  ]);
  for (const id of chunk.moduleIds) {
    assert(!/\/ui\/plan\/|\/node_modules\/|\/embed\/samples\.ts/.test(id), id);
  }
  const files = new Map([["lessons.js", Buffer.from(chunk.code)]]);
  for (const name of [
    "plan_sim_datafusion.js",
    "plan_sim_datafusion_bg.wasm",
  ]) {
    files.set(name, readFileSync(resolve(bindings, name)));
  }
  lessonBundle(revision, files, true);
  mkdirSync(output, { recursive: true });
  for (const [name, bytes] of files)
    writeFileSync(resolve(output, name), bytes);
  console.log(`Prepared Basic Operators for local review: ${revision}`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
