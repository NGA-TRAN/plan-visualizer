// Route Definitions with Lazy Loading
// Implements code splitting for optimal bundle size

import { Component, lazy, Suspense, useState } from "react";
import { createBrowserRouter, Outlet, useLocation } from "react-router-dom";
import queryPanelUrl from "virtual:query-panel-url";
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
          "transition-all duration-300",
          sidebarCollapsed ? "lg:ml-16" : "lg:ml-64",
        )}
      >
        {/* Top header */}
        <header className="sticky top-0 z-30 flex items-center justify-between h-16 px-4 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
          {/* Left: App Name */}
          <div className="flex items-center gap-2">
            <MobileMenuButton />
            <h1 className="text-xl sm:text-2xl lg:text-3xl font-semibold text-gray-900 dark:text-gray-100">
              DataFusion Plan Visualizer
            </h1>
          </div>

          {/* Right: Theme Toggle and Info Links */}
          <div className="flex items-center gap-3">
            <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1 sm:gap-3 text-xs sm:text-sm text-gray-600 dark:text-gray-400">
              <span>
                Powered by{" "}
                <a
                  href="https://www.npmjs.com/package/plan-viz"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 underline"
                >
                  plan-viz
                </a>
              </span>
              <span className="hidden sm:inline">•</span>
              <a
                href="https://github.com/NGA-TRAN/plan-visualizer/issues/new"
                target="_blank"
                rel="noopener noreferrer"
                title="Report a bug or request a feature"
                className="text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 underline whitespace-nowrap"
              >
                Bugs & features
              </a>
            </div>
            <ThemeToggle />
          </div>
        </header>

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
