import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card } from "@/shared/components";
import { QUERY_ROUTE } from "../toolRoutes";

// This fallback must be available even when the optional panel never loads.
export function QueryUnavailable({
  retry,
  detail,
}: {
  retry: () => void;
  detail?: string;
}) {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const [outdated, setOutdated] = useState(false);

  useEffect(() => {
    // A retry can recover a transient failure, but it cannot change the
    // immutable URLs in this build. Compare entry points only after failure.
    const current = document
      .querySelector('script[type="module"][src]')
      ?.getAttribute("src");
    if (!import.meta.env.PROD || !current) return;
    const controller = new AbortController();
    async function checkBuild() {
      try {
        const response = await fetch(import.meta.env.BASE_URL, {
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const html = await response.text();
        const entry = html.match(
          /<script\b[^>]*type="module"[^>]*src="([^"]+)"/i,
        )?.[1];
        if (entry && entry !== current) setOutdated(true);
      } catch {
        // Offline or unreachable: keep the in-place retry available.
      }
    }
    void checkBuild();
    return () => controller.abort();
  }, []);

  if (outdated) {
    return (
      <Card className="max-w-lg space-y-3 p-4 text-gray-900 dark:text-gray-100">
        <div role="alert" className="space-y-1">
          <strong>Plan Visualizer has been updated.</strong>
          <p className="text-sm">
            This tab couldn’t load Query Engine. Open the latest version in a
            new tab to keep your work here.
          </p>
        </div>
        <Link
          to={QUERY_ROUTE}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-700"
        >
          Open latest in new tab
        </Link>
      </Card>
    );
  }

  return (
    <Card className="max-w-lg space-y-3 p-4 text-gray-900 dark:text-gray-100">
      <div role="alert" className="space-y-1">
        <strong>Query Engine is unavailable.</strong>
        <p className="text-sm">
          {detail ??
            (local
              ? "Check your connection and make sure the local preview server is running."
              : "Query Engine needs an internet connection to load. Check your connection and try again.")}
        </p>
      </div>
      <Button size="sm" onClick={retry}>
        Retry
      </Button>
    </Card>
  );
}
