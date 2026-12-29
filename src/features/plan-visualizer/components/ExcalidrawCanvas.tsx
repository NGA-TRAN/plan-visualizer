// ExcalidrawCanvas Component
// Wrapper for @excalidraw/excalidraw with error boundary and theme support

import {
  Component,
  lazy,
  Suspense,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
} from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button, LoadingSpinner } from "@/shared/components";
import { cn } from "@/shared/utils/cn";
import type { ExcalidrawCanvasProps, ExcalidrawScene } from "../types";
import {
  calculateElementBounds,
  CANVAS_OFFSETS,
} from "../hooks/usePlanConverter";

// Load the editor and its stylesheet only when a plan is visualized.
const Excalidraw = lazy(() => import("./ExcalidrawEditor"));

// Error Boundary for catching Excalidraw render failures
interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

class ExcalidrawErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-full p-8 text-center">
          <div className="w-16 h-16 mb-4 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center">
            <AlertTriangle className="w-8 h-8 text-amber-600 dark:text-amber-400" />
          </div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2">
            Visualization Error
          </h3>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4 max-w-md">
            The diagram failed to render. This might be due to a browser
            compatibility issue or invalid data.
          </p>
          {this.state.error && (
            <p className="text-xs text-gray-500 dark:text-gray-500 mb-4 font-mono bg-gray-100 dark:bg-gray-800 p-2 rounded max-w-md overflow-auto">
              {this.state.error.message}
            </p>
          )}
          <Button
            onClick={this.handleReset}
            variant="secondary"
            className="gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            Try Again
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}

// Empty state component
function EmptyCanvas() {
  return (
    <div className="flex flex-col items-center justify-center h-full p-8 text-center">
      <div className="w-20 h-20 mb-4 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
        <svg
          className="w-10 h-10 text-gray-400"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2"
          />
        </svg>
      </div>
      <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-2">
        No Plan Visualized
      </h3>
      <p className="text-sm text-gray-500 dark:text-gray-400 max-w-sm">
        Enter a DataFusion Physical Execution Plan in the input area and click
        "Visualize" to see it as an interactive diagram.
      </p>
    </div>
  );
}

export function ExcalidrawCanvas({
  scene: propScene = null,
  theme = "light",
  fitToContent = false,
}: ExcalidrawCanvasProps) {
  // Use the scene prop directly from plan-viz conversion
  const scene = propScene;
  const elements = scene?.elements;
  const bounds = useMemo(
    () => elements && calculateElementBounds(elements),
    [elements],
  );
  const excalidrawAPIRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const fitted = useRef<{
    scene: ExcalidrawScene;
    width: number;
    height: number;
    manual: boolean;
  } | null>(null);
  function keepView() {
    if (fitted.current) fitted.current.manual = true;
  }

  // Generate a key based on scene content and theme to help React detect changes
  const sceneKey =
    scene && elements
      ? `scene-${theme}-${elements.length}-${JSON.stringify(elements[0]?.id || "")}`
      : `empty-${theme}`;

  // Update scene when propScene changes and center the view
  useEffect(() => {
    if (scene && excalidrawAPIRef.current && elements && elements.length > 0) {
      // Get current app state to preserve user's view position
      const currentAppState = excalidrawAPIRef.current.getAppState?.() || {};

      // Use the scene as returned by plan-viz conversion,
      // preserving scrollX/scrollY for centering.
      // Let Excalidraw handle background color automatically based on theme prop.
      const mergedScene = {
        elements: scene.elements || [],
        appState: {
          ...scene?.appState,
          ...currentAppState,
          // Don't override viewBackgroundColor - let Excalidraw handle it via theme prop
          // Preserve scrollX and scrollY for centering
          scrollX: currentAppState.scrollX ?? scene?.appState?.scrollX ?? 0,
          scrollY: currentAppState.scrollY ?? scene?.appState?.scrollY ?? 0,
          // Collapse sidebar by default
          openSidebar: null,
        },
        files: scene.files || {},
      };

      // Update the scene using the API
      excalidrawAPIRef.current.updateScene(mergedScene);
    }
  }, [scene, elements]);

  // Update when theme changes to ensure Excalidraw picks up the theme
  useEffect(() => {
    if (excalidrawAPIRef.current && scene && elements && elements.length > 0) {
      // Force Excalidraw to update by calling updateScene with current state
      // This ensures theme changes are reflected
      const currentAppState = excalidrawAPIRef.current.getAppState?.() || {};
      excalidrawAPIRef.current.updateScene({
        appState: {
          ...currentAppState,
          // Let Excalidraw handle viewBackgroundColor based on theme prop
        },
      });
    }
  }, [theme, scene, elements]);

  // Show empty state if no scene or elements
  if (!scene || !elements || elements.length === 0) {
    return (
      <div
        className={cn(
          "h-full min-h-[200px] rounded-lg border",
          "bg-white dark:bg-gray-800",
          "border-gray-200 dark:border-gray-700",
        )}
      >
        <EmptyCanvas />
      </div>
    );
  }

  // Use the scene as returned by plan-viz conversion,
  // preserving scrollX/scrollY for centering.
  // Let Excalidraw handle background color automatically based on theme prop.
  const mergedScene = {
    ...scene,
    appState: {
      ...scene?.appState,
      // Don't override viewBackgroundColor - let Excalidraw handle it via theme prop
      // Preserve scrollX and scrollY for centering
      scrollX: scene?.appState?.scrollX ?? 0,
      scrollY: scene?.appState?.scrollY ?? 0,
      // Collapse sidebar by default
      openSidebar: null,
    },
  };

  return (
    <div
      onPointerDownCapture={keepView}
      onWheelCapture={keepView}
      onKeyDownCapture={keepView}
      className={cn(
        "rounded-lg border overflow-hidden planviz-excalidraw",
        "border-gray-200 dark:border-gray-700",
        "h-full w-full flex flex-col",
      )}
    >
      <ExcalidrawErrorBoundary>
        <div className="flex-1 min-h-0" key={sceneKey}>
          <Suspense
            fallback={
              <div
                role="status"
                className="flex h-full items-center justify-center"
              >
                <LoadingSpinner />
                <span className="sr-only">Loading diagram editor</span>
              </div>
            }
          >
            <Excalidraw
              excalidrawAPI={(api) => {
                excalidrawAPIRef.current = api;
                fitted.current = null;
                // If API becomes available and we have a scene, update it immediately
                if (scene && elements && elements.length > 0) {
                  const mergedScene = {
                    elements: scene.elements || [],
                    appState: {
                      ...api.getAppState(),
                      ...scene?.appState,
                      // Don't override viewBackgroundColor - let Excalidraw handle it via theme prop
                      // Preserve scrollX and scrollY for centering
                      scrollX: scene?.appState?.scrollX ?? 0,
                      scrollY: scene?.appState?.scrollY ?? 0,
                      // Collapse sidebar by default
                      openSidebar: null,
                    },
                    files: scene.files || {},
                  };
                  api.updateScene(mergedScene);
                }
              }}
              onChange={(_currentElements, appState) => {
                // Follow layout changes until the user takes control of the
                // editor. Never refit an edited or manually positioned scene.
                const { width, height } = appState;
                const last = fitted.current;
                if (
                  !fitToContent ||
                  appState.isLoading ||
                  width <= 0 ||
                  height <= 0 ||
                  (last?.scene === scene &&
                    (last.manual ||
                      (last.width === width && last.height === height)))
                )
                  return;
                const api = excalidrawAPIRef.current;
                if (!api) return;
                const fit = { scene, width, height, manual: false };
                fitted.current = fit;
                requestAnimationFrame(() => {
                  if (
                    excalidrawAPIRef.current === api &&
                    fitted.current === fit &&
                    !fit.manual
                  ) {
                    // Excalidraw rounds down to 10% steps. For tall plans,
                    // preserve the fit to 1% instead (e.g. 19% rather than 10%).
                    const scale = bounds
                      ? Math.min(
                          width / Math.max(1, bounds.maxX - bounds.minX),
                          (height -
                            CANVAS_OFFSETS.top -
                            CANVAS_OFFSETS.bottom) /
                            Math.max(1, bounds.maxY - bounds.minY),
                        )
                      : 0;
                    api.scrollToContent(elements, {
                      fitToViewport: true,
                      viewportZoomFactor: 0.95,
                      minZoom: Math.max(
                        0.1,
                        Math.min(1, Math.floor(scale * 95) / 100),
                      ),
                      canvasOffsets: CANVAS_OFFSETS,
                      animate: false,
                    });
                  }
                });
              }}
              initialData={mergedScene}
              theme={theme}
              // Keep sidebar non-docked so it doesn't permanently occupy a large column
              // and rely on Excalidraw's default horizontal top menu layout.
              UIOptions={{
                dockedSidebarBreakpoint: 10000,
              }}
            />
          </Suspense>
        </div>
      </ExcalidrawErrorBoundary>
    </div>
  );
}
