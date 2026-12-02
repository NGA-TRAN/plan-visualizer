import zstdWasmUrl from "plan-viz/zstd.wasm?url";

/** Base64 of the Zstandard frame magic that starts every plan dump. */
const PLAN_DUMP_MARKER = "KLUv/";

/**
 * Load plan-viz on demand. Plan dumps also need plan-viz's opt-in decoder,
 * whose WASM must be initialized from the URL Vite assigns to the asset;
 * plan-viz cannot locate it inside the app bundle by itself.
 */
export async function loadPlanViz(
  plan: string,
): Promise<typeof import("plan-viz")> {
  const library = await import("plan-viz");
  if (plan.includes(PLAN_DUMP_MARKER)) {
    const { initPlanDumpDecoder } = await import("plan-viz/plan-dump");
    await initPlanDumpDecoder(zstdWasmUrl);
  }
  return library;
}
