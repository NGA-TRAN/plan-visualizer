// Route Definitions with Lazy Loading
// Implements code splitting for optimal bundle size

import { Component, lazy, Suspense, useState } from "react";
import { createBrowserRouter, Outlet, useLocation } from "react-router-dom";
import queryPanelUrl from "virtual:query-panel-url";
import { QueryEngineLabel } from "@/features/navigation/components/QueryEngineLabel";
import { QueryUnavailable } from "@/features/navigation/components/QueryUnavailable";
import { isQueryRoute } from "@/features/navigation/queryRoute";
import { LoadingSpinner } from "@/shared/components";
import {
  Sidebar,
  MobileMenuButton,
} from "@/features/navigation/components/Sidebar";
import { ThemeToggle } from "@/features/theme/components/ThemeToggle";
import {
  isAssetFailure,
  RefreshNotice,
} from "@/features/plan-visualizer/components/RefreshNotice";
import { useAppStore } from "@/store";
import { cn } from "@/shared/utils/cn";

// Lazy load pages for code splitting
const PlanVisualizerPage = lazy(() =>
  import("@/features/plan-visualizer/components/PlanVisualizerPage").then(
    (m) => ({ default: m.PlanVisualizerPage }),
    (error: unknown) => {
      if (!isAssetFailure(error)) throw error;
      return { default: () => <RefreshNotice /> };
    },
  ),
);

function loadPanel(attempt: number) {
  const url = attempt ? `${queryPanelUrl}?retry=${attempt}` : queryPanelUrl;
  return lazy(
    (): Promise<typeof import("@/features/query/QueryPanel")> =>
      import(/* @vite-ignore */ url),
  );
}

class QueryBoundary extends Component {
  state = { failed: false, attempt: 0, Panel: loadPanel(0) };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  // React.lazy retains rejected promises, and browsers can retain failed
  // imports. Reset both only when the user asks, keeping the Visualizer mounted.
  retry = () => {
    const attempt = this.state.attempt + 1;
    this.setState({ failed: false, attempt, Panel: loadPanel(attempt) });
  };

  render() {
    const { failed, Panel } = this.state;
    if (failed) return <QueryUnavailable retry={this.retry} />;
    return (
      <Suspense fallback={<LoadingSpinner />}>
        <Panel />
      </Suspense>
    );
  }
}

function LocalWorkspace() {
  const location = useLocation();
  const query = isQueryRoute(location);
  const [visited, setVisited] = useState(query);
  const [sharedHash, setSharedHash] = useState(location.hash);
  if (query && !visited) setVisited(true);
  // Don't reload a shared plan over subsequent edits on browser Back.
  if (!query && sharedHash !== location.hash) setSharedHash(location.hash);

  // Keep both editors mounted: the scene includes edits not in the source text.
  return (
    <>
      <div hidden={query}>
        <PlanVisualizerPage sharedHash={sharedHash} />
      </div>
      {visited && (
        <div hidden={!query}>
          <QueryBoundary />
        </div>
      )}
    </>
  );
}

function AppHeader() {
  const location = useLocation();
  const query = __LOCAL_QUERY_ENGINE__ && isQueryRoute(location);
  const tool = query ? "Query Engine" : "Plan Visualizer";
  const packageName = query ? "plan-query-engine" : "plan-viz";
  const issueTitle = encodeURIComponent(`[${tool}] `);
  const linkStyle =
    "text-primary-600 underline hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300";

  return (
    <header className="@container sticky top-0 z-30 h-16 border-b border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
      {/* The expanded sidebar takes 16rem out of the available width. */}
      <div className="grid h-full grid-cols-[1fr_auto] items-center px-1 @md:px-2 @4xl:flex @4xl:gap-3 @4xl:px-4 @max-md:[&_button]:px-1.5">
        <div className="flex items-center gap-1 @md:gap-2">
          <MobileMenuButton />
          <h1 className="text-[clamp(0.8rem,4cqw,1.25rem)] font-semibold text-gray-900 @5xl:text-3xl dark:text-gray-100">
            DataFusion {query ? <QueryEngineLabel /> : "Plan Visualizer"}
          </h1>
        </div>
        <div className="col-span-2 row-start-2 flex items-center justify-center gap-2 text-xs text-gray-600 @4xl:ml-auto @4xl:gap-3 @4xl:text-sm dark:text-gray-400">
          <span>
            Powered by{" "}
            <a
              href={`https://www.npmjs.com/package/${packageName}`}
              target="_blank"
              rel="noopener noreferrer"
              className={linkStyle}
            >
              {packageName}
            </a>
          </span>
          <span aria-hidden="true">•</span>
          <a
            href={`https://github.com/NGA-TRAN/plan-visualizer/issues/new?title=${issueTitle}`}
            target="_blank"
            rel="noopener noreferrer"
            title="Report a bug or request a feature"
            className={linkStyle}
          >
            Bugs &amp; features
          </a>
        </div>
        <ThemeToggle />
      </div>
    </header>
  );
}

// Layout component with Sidebar
function RootLayout() {
  const sidebarCollapsed = useAppStore((state) => state.sidebarCollapsed);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      {/* Sidebar */}
      <Sidebar />

      {/* Main content area */}
      <div
        className={cn(
          "lg:transition-[margin-left] lg:duration-300",
          sidebarCollapsed ? "lg:ml-16" : "lg:ml-64",
        )}
      >
        <AppHeader />

        {/* Page content */}
        <main className="p-6">
          <Suspense
            fallback={
              <div className="flex items-center justify-center h-64">
                <LoadingSpinner size="lg" />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

// React Router uses the raw basename for root navigation. Preserve the slash
// on local Pages-style query URLs so Vite can serve a hard refresh.
const basename = __LOCAL_QUERY_ENGINE__
  ? import.meta.env.BASE_URL
  : import.meta.env.BASE_URL.replace(/\/$/, "") || undefined;

export const router = createBrowserRouter(
  [
    {
      path: "/",
      element: <RootLayout />,
      children: [
        {
          index: true,
          element: __LOCAL_QUERY_ENGINE__ ? (
            <LocalWorkspace />
          ) : (
            <PlanVisualizerPage />
          ),
        },
        {
          path: "settings/*",
          element: (
            <div className="flex items-center justify-center h-64 text-gray-500">
              Settings page coming soon...
            </div>
          ),
        },
      ],
    },
  ],
  {
    basename,
  },
);
