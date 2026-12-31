import type { Runtime } from "./queryApi";
export type * from "./queryApi";

export async function loadEngine(attempt: number): Promise<Runtime> {
  // A failed import can stay in the browser's module map. Only an explicit
  // retry needs a fresh URL; keep the same pinned directory and worker.
  const url = `${__QUERY_ENGINE_BASE__}index.js${attempt ? `?retry=${attempt}` : ""}`;
  const runtime = await import(/* @vite-ignore */ url);
  if (
    runtime.apiVersion !== 1 ||
    typeof runtime.createQueryEngine !== "function" ||
    typeof runtime.listDatasets !== "function"
  ) {
    throw new Error(
      "Incompatible Query Engine. Refresh to load the latest version.",
    );
  }
  return runtime;
}
