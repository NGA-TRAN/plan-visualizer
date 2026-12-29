// PlanVisualizerPage Component
// Main page orchestrating plan input, conversion, and visualization

import {
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { ChevronDown, ChevronUp, GripHorizontal } from "lucide-react";
import { useLocation } from "react-router-dom";
import { Card } from "@/shared/components";
import { useAppStore } from "@/store";
import { useNotifications } from "@/features/notifications/hooks/useNotifications";
import { PlanInput } from "./PlanInput";
import { ExcalidrawCanvas } from "./ExcalidrawCanvas";
import { usePlanConverter } from "../hooks/usePlanConverter";
import { useResizablePanels } from "../hooks/useResizablePanels";
import { SAMPLE_PLANS, getSamplePlan } from "../data/samples";
import { savePlanToStorage } from "@/features/offline/services/storageManager";
import { readPlanFileAsText } from "../utils/readPlanFile";
import { readSharedPlan } from "../utils/sharePlan";
import {
  DEFAULT_PLAN_VIEW,
  isPlanViewSettings,
  type PlanViewSettings,
} from "../utils/planView";
import { readRefreshDraft, RefreshNotice } from "./RefreshNotice";

export function PlanVisualizerPage({ sharedHash }: { sharedHash?: string }) {
  const { hash: routeHash } = useLocation();
  const hash = sharedHash ?? routeHash;
  const sharedLoadId = useRef(0);
  const [isLoadingSharedPlan, setIsLoadingSharedPlan] = useState(false);
  const [shareLinkError, setShareLinkError] = useState<string | null>(null);
  // State
  const [restored] = useState(readRefreshDraft);
  const recovery = useRef(restored);
  const [inputText, setInputText] = useState(restored?.plan ?? "");
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [viewSettings, setViewSettings] =
    useState<PlanViewSettings>(DEFAULT_PLAN_VIEW);
  const [controlsHeight, setControlsHeight] = useState(32);
  // Subscribe to theme changes from store - this ensures Excalidraw updates when theme toggle is clicked
  // The theme prop is passed to ExcalidrawCanvas which passes it to Excalidraw component
  const theme = useAppStore((state) => state.theme.resolved);
  const { notify } = useNotifications();

  // Conversion hook
  const { state, convert, cancel, displayScene } = usePlanConverter();

  // Load shared plans once per URL change. Ignore stale decodes after edits,
  // navigation, or StrictMode effect cleanup.
  useEffect(() => {
    const requestId = ++sharedLoadId.current;
    cancel();
    let cancelled = false;
    setShareLinkError(null);
    // An edited shared plan takes precedence over the original URL on this
    // refresh only. Validate settings against the newly installed renderer.
    const draft = recovery.current;
    if (draft?.url === location.href) {
      import("plan-viz")
        .then(
          ({ getPlanViewCapabilities }) => {
            if (
              !cancelled &&
              requestId === sharedLoadId.current &&
              isPlanViewSettings(draft.settings, getPlanViewCapabilities())
            )
              setViewSettings(draft.settings);
          },
          () => {
            // The refresh notice handles missing modules. Keep the text editable.
          },
        )
        .finally(() => {
          if (requestId === sharedLoadId.current) recovery.current = null;
        });
      return () => {
        cancelled = true;
      };
    }
    recovery.current = null;
    if (!hash.startsWith("#plan=")) {
      setIsLoadingSharedPlan(false);
      return;
    }
    setIsLoadingSharedPlan(true);
    readSharedPlan(hash).then(
      async (shared) => {
        if (cancelled || requestId !== sharedLoadId.current || shared === null)
          return;
        setInputText(shared.plan);
        setViewSettings(shared.settings);
        setSelectedSampleId(null);
        setLoadedFileName(null);
        const result = await convert(shared.plan, shared.settings);
        if (!cancelled && requestId === sharedLoadId.current) {
          if (result?.success && result.settings)
            setViewSettings(result.settings);
          setIsLoadingSharedPlan(false);
        }
      },
      (error: unknown) => {
        if (cancelled || requestId !== sharedLoadId.current) return;
        setShareLinkError(
          error instanceof Error
            ? error.message
            : "Could not open this shared plan.",
        );
        setIsLoadingSharedPlan(false);
      },
    );
    return () => {
      cancelled = true;
      cancel();
    };
  }, [hash, convert, cancel]);

  const cancelSharedLoad = useCallback(() => {
    ++sharedLoadId.current;
    recovery.current = null;
    setIsLoadingSharedPlan(false);
    setShareLinkError(null);
    cancel();
  }, [cancel]);

  // Handle visualization
  const handleVisualize = useCallback(async () => {
    // T010: Empty input validation
    if (!inputText.trim()) {
      notify.warning("Please enter an execution plan to visualize.");
      return;
    }

    // T009: Wire up conversion
    cancelSharedLoad();
    const result = await convert(inputText, {
      ...viewSettings,
      automaticInterpretation: true,
    });
    if (!result) return;

    if (result.success) {
      if (result.settings) setViewSettings(result.settings);
      // Save plan to IndexedDB for offline access
      try {
        if (result.scene) {
          await savePlanToStorage(inputText.trim(), result.scene);
        }
      } catch (error) {
        // Don't fail visualization if storage fails, just log it
        console.warn("Failed to save plan to local storage:", error);
      }
    } else {
      // Error is already stored in state, also show toast
      notify.error(result.error || "Failed to convert plan");
    }
  }, [inputText, viewSettings, convert, notify, cancelSharedLoad]);

  const handleInputChange = useCallback(
    (value: string) => {
      cancelSharedLoad();
      setInputText(value);
      setSelectedSampleId(null);
      setLoadedFileName(null);
      setViewSettings((previous) => ({
        ...previous,
        cohort: undefined,
        input: undefined,
        automaticInterpretation: true,
        interpretation: {},
      }));
    },
    [cancelSharedLoad],
  );

  const handleSelectSample = useCallback(
    (id: string) => {
      const sample = getSamplePlan(id);
      if (!sample) return;
      cancelSharedLoad();
      setSelectedSampleId(id);
      setLoadedFileName(null);
      setInputText(sample.plan);
      setViewSettings((previous) => ({
        ...previous,
        interpretation: sample.interpretation ?? {},
        automaticInterpretation: true,
        cohort: undefined,
        input: undefined,
      }));
    },
    [cancelSharedLoad],
  );

  const handleUploadFile = useCallback(
    async (file: File) => {
      cancelSharedLoad();
      const result = await readPlanFileAsText(file);
      if (!result.ok) {
        if (result.code === "too_large") {
          notify.warning(result.message);
        } else {
          notify.error(result.message);
        }
        return;
      }
      setSelectedSampleId(null);
      setLoadedFileName(result.fileName);
      setInputText(result.contents);
      setViewSettings((previous) => ({
        ...previous,
        interpretation: {},
        automaticInterpretation: true,
        cohort: undefined,
        input: undefined,
      }));
    },
    [notify, cancelSharedLoad],
  );

  const handleViewSettingsChange = useCallback(
    (settings: PlanViewSettings) => {
      cancelSharedLoad();
      setViewSettings({ ...settings, automaticInterpretation: true });
    },
    [cancelSharedLoad],
  );

  const split = useResizablePanels(
    state.status === "error" || shareLinkError ? null : displayScene,
    controlsHeight,
  );
  const inputPanel = useRef<HTMLDivElement>(null);
  const dragOffset = useRef(0);
  const compact = split.compact;

  // When the diagram gets more space keep the plan, display controls and
  // actions in view. "Edit input" brings the sample picker back into view.
  useLayoutEffect(() => {
    const panel = inputPanel.current;
    if (!panel || split.collapsed || (split.manual && !compact)) return;
    panel.scrollTop = compact ? panel.scrollHeight : 0;
  }, [displayScene, compact, split.manual, split.collapsed]);

  return (
    <div>
      <RefreshNotice draft={{ plan: inputText, settings: viewSettings }} />
      {/* Main Content - Resizable Layout */}
      <div
        ref={split.containerRef}
        className="flex h-[var(--workspace-height)] min-h-[352px] flex-col"
      >
        {/* Input Panel */}
        <div
          id="plan-input-panel"
          hidden={split.collapsed}
          style={{ height: split.inputHeight }}
          className="shrink-0"
        >
          <Card
            role="region"
            aria-label="Execution plan input"
            className="h-full overflow-hidden p-3"
          >
            <div ref={inputPanel} className="h-full overflow-y-auto">
              {isLoadingSharedPlan && (
                <p role="status" className="mb-2 text-sm text-gray-500">
                  Opening shared plan…
                </p>
              )}
              <PlanInput
                compact={compact}
                value={inputText}
                onChange={handleInputChange}
                onVisualize={handleVisualize}
                error={
                  shareLinkError ??
                  (state.status === "error" ? state.errorMessage : null)
                }
                samples={SAMPLE_PLANS}
                selectedSampleId={selectedSampleId}
                onSelectSample={handleSelectSample}
                loadedFileName={loadedFileName}
                onUploadFile={handleUploadFile}
                viewSettings={viewSettings}
                onViewSettingsChange={handleViewSettingsChange}
                onControlsHeightChange={setControlsHeight}
                isLoading={state.status === "converting"}
                metricReport={state.metricReport}
                diagnostics={state.diagnostics}
              />
            </div>
          </Card>
        </div>

        <div
          className="flex shrink-0 items-center gap-3 text-xs text-gray-600 dark:text-gray-300"
          style={{ height: split.dividerHeight }}
        >
          <button
            type="button"
            aria-controls="plan-input-panel"
            aria-expanded={!split.collapsed}
            className="inline-flex h-full items-center gap-1 hover:text-primary-600"
            onClick={() => split.setCollapsed(!split.collapsed)}
          >
            {split.collapsed ? (
              <ChevronDown size={16} />
            ) : (
              <ChevronUp size={16} />
            )}
            {split.collapsed ? "Show input" : "Hide input"}
          </button>
          {!split.collapsed && (
            <>
              <div
                role="separator"
                aria-label="Resize panels"
                aria-orientation="horizontal"
                aria-controls="plan-input-panel"
                aria-valuemin={split.min}
                aria-valuemax={split.max}
                aria-valuenow={split.inputHeight}
                aria-valuetext={`${split.inputHeight} pixels for input`}
                title="Drag or use arrow keys to resize. Double-click for auto size."
                tabIndex={0}
                className="flex h-full min-w-8 flex-1 cursor-row-resize touch-none select-none items-center justify-center rounded text-gray-400 hover:text-primary-500 focus-visible:outline-primary-500 before:h-px before:flex-1 before:bg-gray-200 after:h-px after:flex-1 after:bg-gray-200 dark:before:bg-gray-700 dark:after:bg-gray-700"
                onPointerDown={(event) => {
                  if (!event.isPrimary || event.button !== 0) return;
                  dragOffset.current = event.clientY - split.inputHeight;
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId))
                    split.resize(event.clientY - dragOffset.current);
                }}
                onDoubleClick={() => split.resize(null)}
                onKeyDown={(event) => {
                  const heights: Record<string, number> = {
                    ArrowUp: split.inputHeight - 24,
                    ArrowDown: split.inputHeight + 24,
                    Home: split.min,
                    End: split.max,
                  };
                  if (typeof heights[event.key] === "number") {
                    event.preventDefault();
                    split.resize(heights[event.key]);
                  }
                }}
              >
                <GripHorizontal className="mx-2" size={18} />
              </div>
              {compact && !split.manual ? (
                <button
                  className="h-full hover:text-primary-600"
                  type="button"
                  onClick={split.edit}
                >
                  Edit input
                </button>
              ) : (
                <button
                  className="h-full hover:text-primary-600 disabled:text-gray-400"
                  type="button"
                  disabled={!split.canReset}
                  onClick={() => split.resize(null)}
                >
                  Auto size
                </button>
              )}
            </>
          )}
        </div>

        {/* Visualization Panel */}
        <div className="min-h-[200px] flex-1">
          <ExcalidrawCanvas scene={displayScene} theme={theme} fitToContent />
        </div>
      </div>

      {/* Help Text */}
      <div className="mt-2 text-xs text-gray-500 dark:text-gray-400 space-y-1">
        <p>
          <strong>Tip:</strong> Paste your DataFusion EXPLAIN output or upload a
          plain-text plan file (.sql, .txt) or an encoded plan (.dump) into the
          input area.
        </p>
        <p>
          Explore single-node plans, custom operators, distributed execution
          plans, plans with metrics, and encoded plans{" "}
          <span className="text-amber-700 dark:text-amber-400">(beta)</span>.
        </p>
      </div>
    </div>
  );
}
