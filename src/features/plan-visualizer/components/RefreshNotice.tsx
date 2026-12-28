import { useLayoutEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { isQueryRoute } from "@/features/navigation/queryRoute";
import type { PlanViewSettings } from "../utils/planView";

const storageKey = `plan-visualizer:refresh:${import.meta.env.BASE_URL}`;
const message =
  "Part of Plan Visualizer could not load. Check your connection and refresh.";

interface Draft {
  plan: string;
  settings: PlanViewSettings;
}

export function readRefreshDraft(): (Draft & { url: string }) | null {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (draft.url === location.href && typeof draft.plan === "string")
      return draft;
  } catch {
    // Storage may be unavailable in a restricted browser.
  }
  return null;
}

export function isAssetFailure(error: unknown) {
  return (
    error instanceof Error &&
    (error.message === message ||
      /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|unable to preload css/i.test(
        error.message,
      ))
  );
}

// A missing route chunk has no editor yet. For all later imports, preserve
// the latest input (not the input at the time of the failure).
export function RefreshNotice({ draft }: { draft?: Draft }) {
  // Both editors stay mounted. The optional panel handles its own import
  // failures; don't ask the user to reload a working Visualizer on return.
  const route = useLocation();
  const listen =
    draft !== undefined && !(__LOCAL_QUERY_ENGINE__ && isQueryRoute(route));
  const [visible, setVisible] = useState(!draft);
  const [blocked, setBlocked] = useState(false);
  useLayoutEffect(() => {
    if (!listen) return;
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // A failed write is handled before any refresh.
    }
    function onFailure(event: VitePreloadErrorEvent) {
      if (!isAssetFailure(event.payload)) return;
      // Vite rethrows this same error to the converter, inspector or editor.
      // Keep their existing error handling without exposing a hashed URL.
      event.payload.message = message;
      setVisible(true);
    }
    window.addEventListener("vite:preloadError", onFailure);
    return () => window.removeEventListener("vite:preloadError", onFailure);
  }, [listen]);

  if (!visible) return null;
  function refresh() {
    if (draft && (draft.plan || !location.hash.startsWith("#plan="))) {
      try {
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({ ...draft, url: location.href }),
        );
      } catch {
        setBlocked(true);
        return;
      }
    }
    location.reload();
  }

  return (
    <aside
      role="alert"
      className="fixed inset-x-3 bottom-4 z-[100] mx-auto max-w-lg rounded-xl border border-amber-400 bg-white p-4 text-sm text-gray-900 shadow-lg dark:bg-gray-900 dark:text-gray-100"
    >
      <strong>Part of Plan Visualizer couldn’t load.</strong>
      <p className="mt-1">
        Check your connection and refresh. A new version may be available.
      </p>
      {draft && !blocked && (
        <p className="mt-1">
          Your plan and settings will be kept in this tab. Export any diagram
          edits before refreshing.
        </p>
      )}
      {blocked && (
        <p className="mt-2 font-semibold">
          Couldn’t save this plan in the browser. Copy it before reloading
          manually.
        </p>
      )}
      <div className="mt-3 flex gap-3">
        <button
          className="rounded-lg bg-primary-600 px-3 py-2 font-medium text-white hover:bg-primary-700"
          onClick={refresh}
        >
          Refresh now
        </button>
        {draft && (
          <button className="px-2 underline" onClick={() => setVisible(false)}>
            Later
          </button>
        )}
      </div>
    </aside>
  );
}
