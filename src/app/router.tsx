// Route Definitions with Lazy Loading
// Implements code splitting for optimal bundle size

import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  Box,
  FileInput,
  Maximize2,
  Minimize2,
  Network,
} from "lucide-react";
import {
  createBrowserRouter,
  Outlet,
  useLocation,
  useNavigate,
  useNavigationType,
} from "react-router-dom";
import queryPanelUrl from "virtual:query-panel-url";
import simulatorPanelUrl from "virtual:simulator-panel-url";
import fullPlansPanelUrl from "virtual:full-plans-panel-url";
import customPlansPanelUrl from "virtual:custom-plans-panel-url";
import type {
  CustomPlanSession,
  OpenCustomPlan,
} from "@/features/simulator/customPlans";
import { AlphaToolLabel } from "@/features/navigation/components/AlphaToolLabel";
import { QueryUnavailable } from "@/features/navigation/components/QueryUnavailable";
import { activeTool, QUERY_ROUTE } from "@/features/navigation/toolRoutes";
import { Button, LoadingSpinner } from "@/shared/components";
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

type PanelProps = {
  active: boolean;
  onSimulate?: OpenCustomPlan;
  customPlan?: CustomPlanSession;
};

function loadPanel(source: string, attempt: number) {
  const url = attempt ? `${source}?retry=${attempt}` : source;
  return lazy(
    (): Promise<{ default: ComponentType<PanelProps> }> =>
      import(/* @vite-ignore */ url),
  );
}

// Each visited tool has its own lazy import, error state and retry counter.
class ToolBoundary extends Component<
  PanelProps & {
    source: string;
    label: string;
    unavailable: (retry: () => void) => ReactNode;
  }
> {
  state = { failed: false, attempt: 0, Panel: loadPanel(this.props.source, 0) };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  // React.lazy retains rejected promises, and browsers can retain failed
  // imports. Reset both only when the user asks, keeping the Visualizer mounted.
  retry = () => {
    const attempt = this.state.attempt + 1;
    this.setState({
      failed: false,
      attempt,
      Panel: loadPanel(this.props.source, attempt),
    });
  };

  render() {
    const { failed, Panel } = this.state;
    if (failed) return this.props.unavailable(this.retry);
    return (
      <Suspense
        fallback={
          <div
            role="status"
            className="flex items-center gap-2 py-4 text-sm text-gray-700 dark:text-gray-200"
          >
            <div aria-hidden>
              <LoadingSpinner size="sm" />
            </div>
            Loading {this.props.label}…
          </div>
        }
      >
        <Panel
          active={this.props.active}
          onSimulate={this.props.onSimulate}
          customPlan={this.props.customPlan}
        />
      </Suspense>
    );
  }
}

const lessonsLabel = __CUSTOM_PLANS_ENABLED__ ? "Plan Lessons" : "Query Plans";
const simulatorModes = [
  { id: "basic", label: "Basic Operators", Icon: Box },
  ...(__CUSTOM_PLANS_ENABLED__
    ? [{ id: "custom", label: "Query Plans", Icon: FileInput }]
    : []),
  { id: "plans", label: lessonsLabel, Icon: Network },
];

function LocalWorkspace() {
  const location = useLocation();
  const navigate = useNavigate();
  const tool = activeTool(location);
  const query = tool?.id === "query";
  const simulator = __SIMULATOR_ENABLED__ && tool?.id === "simulator";
  const [lastMode, setLastMode] = useState("basic");
  const [customPlan, setCustomPlan] = useState<CustomPlanSession>();
  const view = new URLSearchParams(location.search).get("view");
  const navigation = useNavigationType();
  // A fresh sidebar visit resumes the last mode. Record it in this history
  // entry so Back to an earlier plain Simulator URL still means Basic.
  const resume =
    simulator && !view && lastMode !== "basic" && navigation === "PUSH";
  const mode = resume ? lastMode : view;
  const plans = __FULL_PLANS_ENABLED__ && simulator && mode === "plans";
  const custom = __CUSTOM_PLANS_ENABLED__ && simulator && mode === "custom";
  const currentMode = custom ? "custom" : plans ? "plans" : "basic";
  const currentId = customPlan?.navigationRequestId;
  useEffect(() => {
    if (resume) {
      navigate(`/?tool=simulator&view=${lastMode}`, {
        replace: true,
        state:
          lastMode === "custom" && currentId
            ? { customSession: currentId }
            : null,
      });
    }
  }, [navigate, resume, lastMode, currentId]);
  if (simulator && currentMode !== lastMode) setLastMode(currentMode);
  const basic = simulator && !plans && !custom;
  const openCustomPlan: OpenCustomPlan = (request) => {
    const navigationRequestId = crypto.randomUUID();
    setCustomPlan({ request, navigationRequestId });
    navigate("/?tool=simulator&view=custom", {
      state: { customNavigation: navigationRequestId },
    });
  };
  // Only a direct handoff has a query result one step back. Mode switches
  // and sidebar visits also bind to the session, but are not handoffs.
  const customNavigation = location.state?.customNavigation;
  const historyId = customNavigation ?? location.state?.customSession;
  const currentCustom =
    custom && !!customPlan && (resume || historyId === currentId);
  function selectMode(id: string) {
    navigate(`/?tool=simulator&view=${id}`, {
      state: id === "custom" && currentId ? { customSession: currentId } : null,
    });
  }
  const [visitedQuery, setVisitedQuery] = useState(query);
  const [visitedSimulator, setVisitedSimulator] = useState(basic);
  const [visitedPlans, setVisitedPlans] = useState(plans);
  const [sharedHash, setSharedHash] = useState(location.hash);
  if (query && !visitedQuery) setVisitedQuery(true);
  if (basic && !visitedSimulator) setVisitedSimulator(true);
  if (plans && !visitedPlans) setVisitedPlans(true);
  // Don't reload a shared plan over subsequent edits on browser Back.
  if (!tool && sharedHash !== location.hash) setSharedHash(location.hash);

  // Keep both editors mounted: the scene includes edits not in the source text.
  return (
    <>
      <div hidden={!!tool}>
        <PlanVisualizerPage sharedHash={sharedHash} />
      </div>
      {visitedQuery && (
        <div hidden={!query}>
          <ToolBoundary
            active={query}
            label="Query Engine"
            source={queryPanelUrl}
            onSimulate={__CUSTOM_PLANS_ENABLED__ ? openCustomPlan : undefined}
            unavailable={(retry) => <QueryUnavailable retry={retry} />}
          />
        </div>
      )}
      {__FULL_PLANS_ENABLED__ && simulator && (
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <div
            role="group"
            aria-label="Simulator mode"
            className="flex w-full gap-2 border-b border-gray-200 sm:w-auto sm:gap-5 dark:border-gray-700"
          >
            {simulatorModes.map(({ id, label, Icon }) => {
              const selected = id === currentMode;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={selected}
                  className={cn(
                    "-mb-px flex min-h-11 flex-auto items-center justify-center gap-1.5 rounded-t-md border-b-3 px-1 text-base font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 sm:gap-2 sm:px-2 sm:text-xl",
                    __CUSTOM_PLANS_ENABLED__ &&
                      "max-sm:flex-1 max-sm:flex-col max-sm:gap-1 max-sm:px-0 max-sm:py-1.5 max-sm:text-xs",
                    selected
                      ? "border-primary-600 text-primary-700 dark:border-primary-400 dark:text-primary-300"
                      : "cursor-pointer border-transparent text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white",
                  )}
                  onClick={() => {
                    if (!selected) selectMode(id);
                  }}
                >
                  <Icon aria-hidden className="size-5 shrink-0 sm:size-6" />
                  {label}
                </button>
              );
            })}
          </div>
          {((plans &&
            typeof location.state?.navigationRequestId === "string") ||
            (currentCustom && customNavigation)) && (
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<ArrowLeft size={14} aria-hidden />}
              title="Return to the query and results you started from"
              onClick={() => navigate(-1)}
            >
              Back to query
            </Button>
          )}
          {__CUSTOM_PLANS_ENABLED__ && custom && (
            <span className="flex flex-wrap items-center gap-2 text-xs text-gray-600 sm:ml-auto dark:text-gray-400">
              {__CUSTOM_PLANS_PREVIEW__ ? "Local preview" : "Build"} ·{" "}
              {__CUSTOM_PLANS_REVISION__.slice(0, 7)}
              {["LICENSE", "NOTICE"].map((name) => (
                <a
                  key={name}
                  className="underline"
                  target="_blank"
                  rel="noopener noreferrer"
                  href={`${import.meta.env.BASE_URL}custom-plans/${__CUSTOM_PLANS_REVISION__}/${name}.txt`}
                >
                  {name === "LICENSE" ? "License" : "Notices"}
                </a>
              ))}
            </span>
          )}
          {plans && (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-600 sm:ml-auto dark:text-gray-400">
              Build {__FULL_PLANS_REVISION__.slice(0, 7)}
              {[
                ["LICENSE", `${lessonsLabel} license`],
                ["NOTICE", `${lessonsLabel} notices`],
                ["SAMPLE_NOTICE", "Sample attribution"],
              ].map(([name, label]) => (
                <a
                  key={name}
                  className="underline"
                  target="_blank"
                  rel="noopener noreferrer"
                  href={`${import.meta.env.BASE_URL}full-plans/${__FULL_PLANS_REVISION__}/${name}.txt`}
                >
                  {label}
                </a>
              ))}
            </span>
          )}
        </div>
      )}
      {__CUSTOM_PLANS_ENABLED__ && custom && !currentCustom && (
        <section className="card space-y-3 p-5 text-sm text-gray-700 dark:text-gray-200">
          <h2 className="text-lg font-semibold">Simulate a physical plan</h2>
          {historyId && (
            <p role="status">
              This simulation is no longer available in this tab.
            </p>
          )}
          <p>
            In Query Engine, choose a dataset and write SQL or pick a sample
            query.
          </p>
          <p>
            Select <strong>Run</strong>, <strong>Explain</strong> or{" "}
            <strong>Explain Analyze</strong>, then choose{" "}
            <strong>Simulate plan</strong> in the results. Explain lets you
            explore a supported plan without running the query.
          </p>
          <Button onClick={() => navigate(QUERY_ROUTE)}>
            Open Query Engine
          </Button>
          {customPlan && (
            <Button variant="ghost" onClick={() => selectMode("custom")}>
              Return to current simulation
            </Button>
          )}
        </section>
      )}
      {__CUSTOM_PLANS_ENABLED__ && customPlan && (
        <div hidden={!currentCustom}>
          <ToolBoundary
            active={currentCustom}
            label="Query Plans"
            source={customPlansPanelUrl}
            customPlan={customPlan}
            unavailable={(retry) => (
              <div role="alert" className="text-sm dark:text-gray-100">
                Could not load Query Plans. Check your connection and try again.{" "}
                <Button size="sm" onClick={retry}>
                  Retry
                </Button>
              </div>
            )}
          />
        </div>
      )}
      {__FULL_PLANS_ENABLED__ && visitedPlans && (
        <div hidden={!plans}>
          <ToolBoundary
            active={plans}
            label={lessonsLabel}
            source={fullPlansPanelUrl}
            unavailable={(retry) => (
              <div role="alert" className="text-sm dark:text-gray-100">
                Could not load {lessonsLabel}.{" "}
                <Button size="sm" onClick={retry}>
                  Retry
                </Button>
              </div>
            )}
          />
        </div>
      )}
      {__SIMULATOR_ENABLED__ && visitedSimulator && (
        <div hidden={!basic}>
          <ToolBoundary
            active={basic}
            label="Basic Operators"
            source={simulatorPanelUrl}
            unavailable={(retry) => (
              <div className="space-y-3 text-sm text-gray-900 dark:text-gray-100">
                <p role="alert">
                  Plan Simulator is unavailable. Check your connection and try
                  again.
                </p>
                <Button size="sm" onClick={retry}>
                  Retry
                </Button>
              </div>
            )}
          />
        </div>
      )}
    </>
  );
}

function AppHeader({
  expanded,
  onToggle,
}: {
  expanded: boolean;
  onToggle: () => void;
}) {
  const tool = activeTool(useLocation());
  const toggle = useRef<HTMLButtonElement>(null);
  const previous = useRef(expanded);
  useLayoutEffect(() => {
    if (previous.current !== expanded)
      toggle.current?.focus({ preventScroll: true });
    previous.current = expanded;
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Excalidraw stops Escape even when no command is active. Intercept
      // only an idle editor during capture; let other tools handle it first.
      const target = event.target;
      const editor = target instanceof Element && target.closest(".excalidraw");
      if (event.eventPhase === Event.CAPTURING_PHASE) {
        if (
          !editor ||
          target.matches("input, textarea, [contenteditable]") ||
          editor.querySelector(
            ".dropdown-menu, .popover, .selected-shape-actions",
          )
        )
          return;
      } else if (editor) return;
      // Give lesson dialogs (including those in a shadow root) and editor
      // menus the first Escape. Don't close the workspace along with them.
      if (
        event
          .composedPath()
          .some(
            (el) =>
              el instanceof Element &&
              el.matches('dialog, [role="dialog"], [role="menu"]'),
          ) ||
        Array.from(
          document.querySelectorAll(
            'dialog[open], [role="dialog"], [role="menu"]',
          ),
        ).some((el) => el.getClientRects().length)
      )
        return;
      if (editor) event.stopPropagation();
      onToggle();
    }
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded, onToggle]);

  if (expanded) {
    return (
      <div className="sticky top-0 z-30 flex h-9 items-center justify-end bg-gray-50 px-2 dark:bg-gray-900">
        <Button
          ref={toggle}
          variant="ghost"
          size="sm"
          onClick={onToggle}
          title="Restore workspace (Esc)"
          leftIcon={<Minimize2 size={16} aria-hidden />}
        >
          Restore workspace
        </Button>
      </div>
    );
  }
  const packageName = tool?.packageName ?? "plan-viz";
  const issueTitle = encodeURIComponent(
    `[${tool?.name ?? "Plan Visualizer"}] `,
  );
  const linkStyle =
    "text-primary-600 underline hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300";

  return (
    <header className="@container sticky top-0 z-30 h-16 border-b border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
      {/* Size for the space left by the sidebar. Keep links on a second
          row until the title and both workspace controls fit beside them. */}
      <div className="grid h-full grid-cols-[1fr_auto] items-center px-1 @md:px-2 @5xl:flex @5xl:gap-3 @5xl:px-4 @max-md:[&_button]:px-1.5">
        <div className="flex items-center gap-1 @md:gap-2">
          <MobileMenuButton />
          <h1 className="text-[clamp(0.875rem,3.7cqw,1.25rem)] font-semibold text-gray-900 @max-md:tracking-tight @5xl:text-2xl @6xl:text-3xl dark:text-gray-100">
            <span className="@max-sm:sr-only">DataFusion</span>{" "}
            {tool ? <AlphaToolLabel name={tool.name} /> : "Plan Visualizer"}
          </h1>
        </div>
        <div className="col-span-2 row-start-2 flex items-center justify-center gap-2 text-xs text-gray-600 @5xl:ml-auto @5xl:gap-3 @5xl:text-sm dark:text-gray-400">
          <span>
            Powered by{" "}
            <a
              href={
                tool?.packageUrl ??
                `https://www.npmjs.com/package/${packageName}`
              }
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
        <div className="flex items-center">
          <Button
            ref={toggle}
            variant="ghost"
            size="sm"
            onClick={onToggle}
            title="Expand workspace"
            aria-label="Expand workspace"
          >
            <Maximize2 className="h-5 w-5" aria-hidden />
          </Button>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

// Layout component with Sidebar
function RootLayout() {
  const sidebarCollapsed = useAppStore((state) => state.sidebarCollapsed);
  const tool = activeTool(useLocation());
  const simulator = __SIMULATOR_ENABLED__ && tool?.id === "simulator";
  const current = tool?.id ?? "visualizer";
  const [expandedTool, setExpandedTool] = useState<string | null>(null);
  const wide = expandedTool === current;
  // Expansion is temporary, including across Back/Forward between tools.
  if (expandedTool && !wide) setExpandedTool(null);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      {/* Sidebar */}
      {!wide && <Sidebar />}

      {/* Main content area */}
      <div
        className={cn(!wide && (sidebarCollapsed ? "lg:ml-16" : "lg:ml-64"))}
      >
        <AppHeader
          expanded={wide}
          onToggle={() => setExpandedTool(wide ? null : current)}
        />

        {/* Page content */}
        <main
          className={cn(
            wide
              ? "p-2 [--workspace-height:calc(100dvh-52px)] [--workspace-gain:60px]"
              : simulator
                ? "p-3 sm:p-4"
                : tool
                  ? "p-6"
                  : "px-3 pt-3 sm:px-6 [--workspace-height:calc(100dvh-84px)]",
          )}
        >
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
