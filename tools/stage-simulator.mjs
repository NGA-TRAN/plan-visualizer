// Trusted local checkout only. Do not install its dependencies in the host,
// run its demo/config, or put any of these files in public/ or dist/.
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "vite";
import { approvedPlan, prepareRelease } from "./query-release.ts";
import { runtime } from "./query-archive.ts";
import { lessonBundle, lessonFiles } from "./simulator-release.ts";

const prepared = process.argv[2] === "--prepared";
if (
  prepared
    ? process.argv.length !== 4 || !/^[a-f0-9]{40}$/.test(process.argv[3])
    : process.argv.length !== 3
) {
  throw new Error(
    "Usage: npm run stage:simulator -- PATH_TO_SIMULATOR | --prepared FULL_SHA",
  );
}
const outDir = resolve("build/simulator");

// Use the same checked archive as Pages, never the prototype's query worker.
const { active } = approvedPlan();
if (!active) throw new Error("No approved Query Engine available");
const release = await prepareRelease({ active, previous: [] });
const files = release.runtimes.get(active.sha256);

// Stage the exact review snapshot, even if the private working tree has
// moved on or still has an older WASM binary in its public directory.
async function stagePrepared(sha) {
  const dir = resolve("build/simulator-review", sha, "bundle");
  const inputs = new Map();
  for (const name of lessonFiles)
    inputs.set(name, await readFile(resolve(dir, name)));
  lessonBundle(sha, inputs, true);
  const revision = sha.slice(0, 7);
  await mkdir(outDir, { recursive: true });
  for (const [name, bytes] of inputs) {
    const contents =
      name === "lessons.js"
        ? `const __SIMULATOR_BASE__ = import.meta.env.BASE_URL;
export const revision = ${JSON.stringify(revision)};
${bytes.toString()}`
        : bytes;
    await writeFile(resolve(outDir, name), contents);
  }
  return revision;
}

async function stageCheckout(root) {
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const revision =
    git("rev-parse", "--short", "HEAD") +
    (git("status", "--porcelain") ? "+" : "");
  await build({
    root,
    configFile: false,
    publicDir: false,
    envFile: false,
    esbuild: { jsx: "automatic" },
    // The host's dev server resolves BASE_URL when it serves the staged module.
    define: { "import.meta.env.BASE_URL": "__lessonBase" },
    build: {
      outDir,
      emptyOutDir: true,
      lib: {
        entry: resolve(root, "src/embed/localLessons.tsx"),
        formats: ["es"],
        fileName: () => "lessons.js",
      },
      rollupOptions: {
        external: /^react(?:-dom)?(?:\/|$)/,
        output: {
          inlineDynamicImports: true,
          banner: `const __lessonBase = import.meta.env.BASE_URL;
export const revision = ${JSON.stringify(revision)};`,
        },
      },
    },
  });

  // Some individual lessons use the Simulator's own DataFusion bindings.
  for (const file of [
    "plan_sim_datafusion.js",
    "plan_sim_datafusion_bg.wasm",
  ]) {
    await copyFile(
      resolve(root, "public/datafusion", file),
      resolve(outDir, file),
    );
  }
  return revision;
}

const revision = prepared
  ? await stagePrepared(process.argv[3])
  : await stageCheckout(resolve(process.argv[2]));
const engineDir = resolve(outDir, "query-engine");
await mkdir(engineDir, { recursive: true });
for (const name of runtime) {
  await writeFile(resolve(engineDir, name), files.get(name));
}
console.log(
  `Staged plan-sim ${revision} and plan-query-engine ${active.version}`,
);
