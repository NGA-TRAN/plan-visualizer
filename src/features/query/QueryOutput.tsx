import { useEffect, useState } from "react";
import { Workflow } from "lucide-react";
import { ExcalidrawCanvas } from "@/features/plan-visualizer/components/ExcalidrawCanvas";
import { PlanViewControls } from "@/features/plan-visualizer/components/PlanViewControls";
import { usePlanConverter } from "@/features/plan-visualizer/hooks/usePlanConverter";
import {
  DEFAULT_PLAN_VIEW,
  type PlanViewSettings,
} from "@/features/plan-visualizer/utils/planView";
import { Button } from "@/shared/components";
import { useAppStore } from "@/store";
import { dataLayoutLabel, optimizerOverrides } from "./bikeShare";
import type { QueryRun } from "./engine";
import { QueryTable } from "./QueryTable";
import type { CompletedQuery } from "./useQuerySession";

const planStyle =
  "max-h-56 overflow-auto rounded-lg bg-gray-50 p-3 text-xs leading-5 dark:bg-gray-900";

export function planFor(run: QueryRun) {
  return run.request.action === "analyze" ? run.measuredPlan : run.physicalPlan;
}

function planTitle(run: QueryRun) {
  return run.request.action === "analyze"
    ? "Physical plan with metrics"
    : "Physical plan";
}

function RunLayout({ run }: { run: QueryRun }) {
  const { rangeLayout } = run.request.settings;
  if (rangeLayout === undefined) return null;
  return (
    <span className="inline-block rounded-md bg-gray-100 px-2 py-1 text-xs font-normal text-gray-700 dark:bg-gray-700 dark:text-gray-200">
      Data layout: {dataLayoutLabel(rangeLayout)}
    </span>
  );
}

// Show the submitted settings even when the editor has moved on to another draft.
function RunSettings({ run }: { run: QueryRun }) {
  const { settings } = run.request;
  if (!settings.optimizer) return null;
  const overrides = optimizerOverrides(settings.optimizer);
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600 dark:text-gray-300">
      <span>Target partitions: {settings.targetPartitions}</span>
      <span>Batch size: {settings.batchSize}</span>
      {overrides.length === 0 ? (
        <span>Optimizer: defaults</span>
      ) : (
        <>
          <span>Optimizer overrides:</span>
          {overrides.map(([key, value]) => (
            <code
              key={key}
              className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900 [overflow-wrap:anywhere] dark:bg-amber-900 dark:text-amber-100"
            >
              {key} = {String(value)}
            </code>
          ))}
        </>
      )}
    </p>
  );
}

type OutputProps = {
  completed: CompletedQuery;
  previous: boolean;
  busy: boolean;
  visualize: () => void;
};

export function QueryOutput({
  completed,
  previous,
  busy,
  visualize,
}: OutputProps) {
  const { run, elapsedMs } = completed;
  const { result, request } = run;
  const { settings, dataset } = request;
  const plan = planFor(run);
  const heading = {
    run: "Results",
    explain: "Explain",
    analyze: "Explain Analyze",
  }[request.action];

  return (
    <section className="space-y-3 border-t border-gray-200 pt-3 dark:border-gray-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status">
          <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
            <span>
              {previous && (
                <span className="text-amber-700 dark:text-amber-300">
                  Previous ·{" "}
                </span>
              )}
              {heading}
            </span>
            <RunLayout run={run} />
          </h3>
          <RunSettings run={run} />
          <p className="text-xs text-gray-600 dark:text-gray-300">
            {result && (
              <>
                {result.totalRows === null
                  ? "Total unknown"
                  : `${result.totalRows} ${result.totalRows === 1 ? "row" : "rows"}`}
                {result.truncated &&
                  ` · Preview truncated to ${result.rows.length} rows`}
                {" · "}
              </>
            )}
            {elapsedMs.toFixed(1)} ms wall time
          </p>
        </div>
        <Button
          size="sm"
          leftIcon={<Workflow aria-hidden size={16} />}
          disabled={busy || !plan?.trim()}
          onClick={visualize}
        >
          Visualize plan
        </Button>
      </div>
      {run.diagnostics.length > 0 && (
        <p className="whitespace-pre-wrap break-words text-sm">
          {run.diagnostics.join("\n")}
        </p>
      )}
      {result && (
        <QueryTable
          label="Query results"
          fields={result.fields}
          rows={result.rows}
        />
      )}
      {!plan?.trim() ? (
        <p className="text-sm">No physical plan was returned for this query.</p>
      ) : (
        !result && (
          <div>
            <h4 className="mb-1 text-sm font-medium">{planTitle(run)}</h4>
            <pre tabIndex={0} className={planStyle}>
              {plan}
            </pre>
          </div>
        )
      )}
      {run.logicalPlan && (
        <div>
          <h4 className="mb-1 text-sm font-medium">Logical plan</h4>
          <pre tabIndex={0} className={planStyle}>
            {run.logicalPlan}
          </pre>
        </div>
      )}
      <details className="text-xs text-gray-600 dark:text-gray-300">
        <summary className="cursor-pointer">
          Run details · DataFusion {run.engineVersion}
        </summary>
        <p className="my-2">
          {dataset.id} v{dataset.version} · Target partitions:{" "}
          {settings.targetPartitions} · Batch size: {settings.batchSize} ·
          Preview limit: {request.previewRows} rows
        </p>
        {settings.optimizer && (
          <div className="mb-2 [overflow-wrap:anywhere]">
            {optimizerOverrides(settings.optimizer).map(([name, value]) => (
              <div key={name}>
                <code>
                  datafusion.optimizer.{name} = {String(value)}
                </code>
              </div>
            ))}
          </div>
        )}
        <pre tabIndex={0} className={planStyle}>
          {request.sql}
        </pre>
      </details>
    </section>
  );
}

// A separate, run-keyed converter never falls back to another query's scene
// and never updates the user's main Visualizer editor.
export function QueryPlan({
  run,
  previous,
}: {
  run: QueryRun;
  previous: boolean;
}) {
  const theme = useAppStore((state) => state.theme.resolved);
  const { convert, state, hasElements } = usePlanConverter();
  const plan = planFor(run);
  const measured = run.request.action === "analyze";
  const [view, setView] = useState<PlanViewSettings>(() =>
    measured
      ? { ...DEFAULT_PLAN_VIEW, display: "labels", metric: "output_rows" }
      : DEFAULT_PLAN_VIEW,
  );
  const [applied, setApplied] = useState(view);

  useEffect(() => {
    if (plan) void convert(plan, applied);
  }, [convert, plan, applied]);

  return (
    <div className="min-w-0 space-y-3">
      <div className="space-y-1">
        <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
          <span>
            {previous && "Previous · "}
            {planTitle(run)}
          </span>
          <RunLayout run={run} />
        </h3>
        <RunSettings run={run} />
      </div>
      {measured && plan && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <PlanViewControls
            groupPrefix="query-"
            plan={plan}
            settings={view}
            onChange={setView}
            isSample={false}
          />
          <Button
            size="sm"
            disabled={view === applied || state.status === "converting"}
            onClick={() => setApplied(view)}
          >
            Redraw
          </Button>
          {view !== applied && (
            <p className="text-xs text-gray-600 dark:text-gray-300">
              Redraw replaces diagram edits without running SQL again.
            </p>
          )}
        </div>
      )}
      {state.status === "error" ||
      (state.status === "success" && !hasElements) ? (
        <p
          role="alert"
          className="break-words text-sm text-red-700 dark:text-red-300"
        >
          Could not draw the plan. {state.errorMessage} The original plan is
          available below.
        </p>
      ) : state.scene ? (
        <div className="h-[calc(100dvh-17rem+var(--workspace-gain,0px))] min-h-[340px]">
          <ExcalidrawCanvas scene={state.scene} theme={theme} fitToContent />
        </div>
      ) : (
        <p role="status">Drawing plan…</p>
      )}
      {state.diagnostics.length > 0 && (
        <p className="whitespace-pre-wrap break-words text-sm">
          {state.diagnostics.join("\n")}
        </p>
      )}
      <pre tabIndex={0} className={planStyle}>
        {plan}
      </pre>
    </div>
  );
}
