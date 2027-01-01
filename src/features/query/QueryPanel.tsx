import { useRef, useState } from "react";
import {
  ArrowLeft,
  Database,
  MonitorPlay,
  Play,
  RotateCcw,
  Square,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { QueryUnavailable } from "@/features/navigation/components/QueryUnavailable";
import { QUERY_ROUTE } from "@/features/navigation/toolRoutes";
import { exampleFromUrl, exampleRoute } from "@/features/navigation/fullPlans";
import { Button, Card } from "@/shared/components";
import { cn } from "@/shared/utils/cn";
import { dataLayoutLabel, sampleSettings } from "./bikeShare";
import { matchLesson, resolveDraft } from "./lessonMatch";
import type { DatasetManifest, QueryRequest } from "./engine";
import {
  legacyOptimizerSettings,
  parseOptimizer,
  sameOptimizer,
} from "./optimizer";
import { OptimizerOptions } from "./OptimizerOptions";
import { QueryCatalog } from "./QueryCatalog";
import { QueryOutput, QueryPlan, planFor } from "./QueryOutput";
import type { OpenCustomPlan } from "@/features/simulator/customPlans";
import {
  useQueryRunner,
  useQuerySession,
  type Session,
} from "./useQuerySession";

const missingPlan = (
  <p role="status">
    No query plan is available in this session. Go back and run a query to
    create one.
  </p>
);

export default function QueryPanel({
  onSimulate,
}: {
  onSimulate?: OpenCustomPlan;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const planView = params.get("view") === "plan";
  const { session, error, retry } = useQuerySession();

  function backToQuery() {
    if (location.state?.fromQuery) navigate(-1);
    else {
      const example =
        __FULL_PLANS_ENABLED__ && exampleFromUrl(params, "example");
      navigate(example ? exampleRoute("query", example) : QUERY_ROUTE, {
        replace: true,
      });
    }
  }

  return (
    <section className="min-w-0 space-y-3 text-gray-900 dark:text-gray-100">
      {planView ? (
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<ArrowLeft aria-hidden size={16} />}
          onClick={backToQuery}
        >
          Back to query
        </Button>
      ) : (
        <p className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-gray-600 dark:text-gray-300">
          <span>
            Apache DataFusion {__QUERY_DATAFUSION_VERSION__.split(".")[0]} ·
            Runs locally in your browser
          </span>
          {import.meta.env.PROD && (
            <span className="whitespace-nowrap">
              <a
                className="underline"
                href={`${__QUERY_ENGINE_BASE__}LICENSE.txt`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Engine license
              </a>
              {" · "}
              <a
                className="underline"
                href={`${__QUERY_ENGINE_BASE__}NOTICE.txt`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Engine notices
              </a>
            </span>
          )}
        </p>
      )}
      {session ? (
        <Workspace
          session={session}
          onSimulate={onSimulate}
          planView={planView}
          selectedId={location.state?.runId}
        />
      ) : planView ? (
        missingPlan
      ) : error ? (
        <QueryUnavailable retry={retry} detail={error.detail} />
      ) : (
        <p role="status" className="text-sm">
          Loading Query Engine…
        </p>
      )}
    </section>
  );
}

const fields = [
  { key: "targetPartitions", label: "Target partitions", min: 1, max: 64 },
  { key: "batchSize", label: "Batch size", min: 1, max: 65536 },
  { key: "previewRows", label: "Preview rows", min: 0, max: 10000 },
] as const;

type WorkspaceProps = {
  session: Session;
  onSimulate?: OpenCustomPlan;
  planView: boolean;
  selectedId?: string;
};

function datasetKey({ dataset }: DatasetManifest) {
  return dataset.version === "1"
    ? dataset.id
    : `${dataset.id}@${dataset.version}`;
}

function initialEditor(manifest: DatasetManifest, session: Session) {
  const tinyShop = manifest === session.initialDataset;
  const mediumShop =
    __CUSTOM_PLANS_ENABLED__ && manifest.dataset.id === "medium-shop";
  const first = manifest.presets[0];
  const settings = sampleSettings(manifest.rangeTables ? first : undefined);
  return {
    draft: first?.sql ?? "",
    options: {
      ...settings,
      targetPartitions: mediumShop ? "4" : settings.targetPartitions,
      optimizerOpen: !!settings.optimizerText,
      batchSize: tinyShop ? "3" : mediumShop ? "16" : "1024",
      previewRows: "50",
    },
  };
}

function DataLayout({
  range,
  onChange,
  onRestore,
}: {
  range: boolean;
  onChange: (range: boolean) => void;
  onRestore?: () => void;
}) {
  return (
    <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5">
      <span id="query-layout-label">Data layout</span>
      <div
        role="radiogroup"
        aria-labelledby="query-layout-label"
        aria-describedby="query-layout-help"
        className="flex min-w-0 max-w-full rounded-lg border border-gray-300 p-0.5 text-xs font-medium dark:border-gray-600"
      >
        {[false, true].map((ranged) => (
          <label
            key={String(ranged)}
            className={cn(
              "relative flex cursor-pointer items-center rounded-md px-2.5 py-2 text-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary-500",
              range === ranged
                ? "bg-primary-600 text-white"
                : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700",
            )}
          >
            <input
              type="radio"
              name="query-layout"
              checked={range === ranged}
              onChange={() => onChange(ranged)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            {dataLayoutLabel(ranged)}
          </label>
        ))}
      </div>
      <p
        id="query-layout-help"
        className="flex-1 basis-64 text-xs text-gray-600 dark:text-gray-300"
      >
        {range
          ? "Rides and stations share four station ID ranges. Within each partition, rides are sorted by station ID, then start hour."
          : "Rides from different stations share two partitions with no declared partition key or sort order. Stations use one partition."}
      </p>
      {onRestore && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="px-1.5 text-xs text-primary-700 dark:text-primary-300"
          leftIcon={<RotateCcw aria-hidden size={14} />}
          title={
            __CUSTOM_PLANS_ENABLED__
              ? "Restore target partitions and optimizer options for this layout"
              : "Restore data layout, target partitions and optimizer options"
          }
          onClick={onRestore}
        >
          {__CUSTOM_PLANS_ENABLED__
            ? "Restore recommended settings"
            : "Restore sample settings"}
        </Button>
      )}
    </div>
  );
}

function Workspace({
  session,
  planView,
  selectedId,
  onSimulate,
}: WorkspaceProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const requested =
    __FULL_PLANS_ENABLED__ &&
    params.get("tool") === "query" &&
    params.has("example");
  const example = requested ? exampleFromUrl(params, "example") : undefined;
  const source =
    example &&
    session.optimizerSettings &&
    resolveDraft(example, session.datasets, session.optimizerSettings);
  const [personalDataset, setPersonalDataset] = useState(
    session.initialDataset,
  );
  const manifest = source?.manifest ?? personalDataset;
  const workspace = example ? exampleRoute("query", example) : QUERY_ROUTE;
  const editorKey = example ? workspace : datasetKey(manifest);
  const [catalogOpen, setCatalogOpen] = useState(
    () => window.matchMedia("(min-width: 768px)").matches,
  );
  type Editor = ReturnType<typeof initialEditor> & {
    defaults?: ReturnType<typeof sampleSettings>;
  };
  const [editors, setEditors] = useState(() => new Map<string, Editor>());
  const original = source?.editor;
  const saved = editors.get(editorKey);
  const { draft, options } =
    saved ?? original ?? initialEditor(manifest, session);
  const form = useRef<HTMLFormElement>(null);
  const { completed, status, busyElsewhere, execute, cancel, reset } =
    useQueryRunner(session, workspace);
  if (__FULL_PLANS_ENABLED__ && requested && !original) {
    return (
      <div role="alert">
        This example is not available with this Query Engine.{" "}
        <Button size="sm" onClick={() => navigate(QUERY_ROUTE)}>
          My query
        </Button>
      </div>
    );
  }
  const busy = status.kind === "pending";
  const catalog =
    session.optimizerSettings ??
    (manifest.rangeTables ? legacyOptimizerSettings : []);
  const optimizer = parseOptimizer(options.optimizerText, catalog);
  const disabled = busy || busyElsewhere || !draft.trim() || !!optimizer.error;
  const simulation =
    __FULL_PLANS_ENABLED__ && session.optimizerSettings
      ? matchLesson(
          manifest,
          draft,
          options,
          optimizer,
          session.optimizerSettings,
        )
      : undefined;
  const edited =
    original &&
    (draft !== original.draft ||
      options.targetPartitions !== original.options.targetPartitions ||
      options.rangeLayout !== original.options.rangeLayout ||
      options.batchSize !== original.options.batchSize ||
      options.previewRows !== original.options.previewRows ||
      options.optimizerText !== original.options.optimizerText);
  const preset = manifest.presets.find(({ sql }) => sql === draft);
  const recommended =
    !example && preset && manifest.rangeTables
      ? sampleSettings(
          preset,
          __CUSTOM_PLANS_ENABLED__ ? options.rangeLayout : undefined,
        )
      : undefined;
  // Remember the last sample's defaults even while its SQL is being edited.
  const defaults = recommended ?? saved?.defaults;
  const modified =
    recommended &&
    (options.rangeLayout !== recommended.rangeLayout ||
      options.targetPartitions !== recommended.targetPartitions ||
      !!optimizer.error ||
      !sameOptimizer(
        optimizer.values,
        parseOptimizer(recommended.optimizerText, catalog).values,
      ));
  const { dataset, learning } = manifest;
  const customEnabled =
    __CUSTOM_PLANS_ENABLED__ &&
    onSimulate &&
    dataset.version === "1" &&
    typeof session.engine.resolveSimulationInputs === "function";
  const targetPartitions = Number(options.targetPartitions);
  const batchSize = Number(options.batchSize);
  const previewRows = Number(options.previewRows);
  const request = completed?.run.request;
  const previous =
    status.kind !== "success" ||
    request?.sql !== draft ||
    request.dataset.id !== dataset.id ||
    request.dataset.version !== dataset.version ||
    request.settings.targetPartitions !== targetPartitions ||
    request.settings.batchSize !== batchSize ||
    !!request.settings.rangeLayout !== options.rangeLayout ||
    !!optimizer.error ||
    !sameOptimizer(request.settings.optimizer, optimizer.values) ||
    !options.previewRows ||
    request.previewRows !== previewRows;

  function selectDataset(key: string) {
    const next = session.datasets.find((item) => datasetKey(item) === key);
    if (!next || next === manifest) return;
    reset();
    setPersonalDataset(next);
  }

  function setEditor(editor: Editor) {
    setEditors((current) =>
      new Map(current).set(editorKey, { defaults, ...editor }),
    );
  }

  function setDraft(sql: string) {
    setEditor({ draft: sql, options });
  }

  function applySample(
    selected: DatasetManifest["presets"][number],
    settings = sampleSettings(selected),
    restore = false,
  ) {
    if (!manifest.rangeTables) {
      setDraft(selected.sql);
      return;
    }
    // A custom target and the free-form editor are independent. Preserve
    // even incomplete text, including an intentional return to DF defaults.
    const preserve = __CUSTOM_PLANS_ENABLED__ && !restore && defaults;
    const keepTarget =
      preserve && options.targetPartitions !== defaults.targetPartitions;
    const keepText =
      preserve && options.optimizerText !== defaults.optimizerText;
    setEditor({
      defaults: settings,
      draft: selected.sql,
      options: {
        ...options,
        rangeLayout: settings.rangeLayout,
        targetPartitions: keepTarget
          ? options.targetPartitions
          : settings.targetPartitions,
        optimizerText: keepText
          ? options.optimizerText
          : settings.optimizerText,
        optimizerOpen: keepText
          ? options.optimizerOpen
          : !!settings.optimizerText,
      },
    });
  }

  function submit(action: QueryRequest["action"]) {
    if (disabled || !form.current?.reportValidity()) return;
    void execute({
      action,
      ...(customEnabled && { simulationInputs: { version: 2 } }),
      sql: draft,
      dataset,
      settings: {
        targetPartitions,
        batchSize,
        ...(manifest.rangeTables && { rangeLayout: options.rangeLayout }),
        ...(catalog.length > 0 && { optimizer: optimizer.values }),
      },
      previewRows,
    });
  }

  return (
    <>
      {/* Keep the editor, selection and its scroll containers mounted on Back. */}
      <div hidden={planView} key={workspace}>
        {__FULL_PLANS_ENABLED__ && example && original && (
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<ArrowLeft size={14} aria-hidden />}
              onClick={() => {
                if (location.state?.fromSimulator) navigate(-1);
                else navigate(exampleRoute("simulator", example));
              }}
            >
              Back to Simulator
            </Button>
            <span>
              Simulator example · {example.lesson.label} ·{" "}
              {example.layout.label}
              {edited ? " · Edited" : ""}
            </span>
            {edited && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                title="Replace this example’s edited SQL and settings with the lesson defaults"
                onClick={() => setEditor(original)}
              >
                Restore lesson settings
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => navigate(QUERY_ROUTE)}
            >
              My query
            </Button>
          </div>
        )}
        <Card
          role="region"
          aria-label="Query editor"
          className="@container max-h-[calc(100dvh-9rem+var(--workspace-gain,0px))] min-h-56 overflow-auto"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-gray-200 p-3 text-sm dark:border-gray-700">
            <Button
              variant="secondary"
              size="sm"
              aria-expanded={catalogOpen}
              aria-controls={catalogOpen ? "query-catalog" : undefined}
              leftIcon={<Database aria-hidden size={15} />}
              onClick={() => setCatalogOpen(!catalogOpen)}
            >
              Catalog
            </Button>
            <label className="flex min-w-0 max-w-full flex-auto items-center gap-2 @xl:flex-none">
              Dataset
              <select
                className="input min-w-0 py-1.5 text-ellipsis @max-md:px-1.5 @max-md:text-xs"
                disabled={!!example}
                aria-describedby={learning ? "dataset-description" : undefined}
                value={datasetKey(manifest)}
                onChange={(event) => selectDataset(event.target.value)}
              >
                {session.datasets.map((item) => (
                  <option key={datasetKey(item)} value={datasetKey(item)}>
                    {item.label}
                    {item.dataset.version !== "1" &&
                      ` v${item.dataset.version}`}
                    {item.learning && ` · ${item.learning.focus}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 max-w-full flex-auto items-center gap-2 @max-md:w-full @max-md:flex-col @max-md:items-start @max-md:gap-1 @xl:ml-auto @xl:flex-none @4xl:flex-1 @4xl:justify-end">
              <span className="shrink-0">Sample query</span>
              <select
                disabled={!!example}
                aria-describedby={
                  manifest.rangeTables ? "query-sample-help" : undefined
                }
                className="input min-w-0 py-1.5 text-ellipsis @max-md:px-1.5 @max-md:text-xs"
                value={preset?.id ?? ""}
                onChange={(event) => {
                  const selected = manifest.presets.find(
                    ({ id }) => id === event.target.value,
                  );
                  if (selected) applySample(selected);
                }}
              >
                <option value="" disabled>
                  Custom SQL
                </option>
                {manifest.presets.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {learning && (
              <details
                key={datasetKey(manifest)}
                className="w-full text-xs leading-relaxed text-gray-600 dark:text-gray-300"
              >
                <summary className="cursor-pointer">
                  <span id="dataset-description">{learning.description}</span>{" "}
                  <span className="font-medium text-primary-700 dark:text-primary-300">
                    Learning goals
                  </span>
                </summary>
                <ul className="mt-1 list-disc pl-5">
                  {learning.objectives.map((goal) => (
                    <li key={goal}>{goal}</li>
                  ))}
                </ul>
                <p className="mt-1">
                  Open a table in Catalog to see source partitions, batches and
                  ordering. Target partitions and batch size are runtime
                  settings.
                </p>
              </details>
            )}
            {manifest.rangeTables && (
              <>
                <span id="query-sample-help" className="sr-only">
                  Samples suggest a data layout, target partitions and optimizer
                  options.
                  {__CUSTOM_PLANS_ENABLED__ &&
                    " Edited settings are preserved."}
                </span>
                <DataLayout
                  range={options.rangeLayout}
                  onChange={(rangeLayout) => {
                    if (__CUSTOM_PLANS_ENABLED__ && preset && !example)
                      applySample(preset, sampleSettings(preset, rangeLayout));
                    else
                      setEditor({
                        draft,
                        options: { ...options, rangeLayout },
                      });
                  }}
                  onRestore={
                    modified && preset
                      ? () => applySample(preset, recommended, true)
                      : undefined
                  }
                />
              </>
            )}
          </div>

          <div
            className={cn(
              "grid grid-cols-1",
              catalogOpen && "@2xl:grid-cols-[min(36%,20rem)_minmax(0,1fr)]",
            )}
          >
            {catalogOpen && (
              <QueryCatalog
                key={editorKey}
                manifest={manifest}
                rangeLayout={options.rangeLayout}
              />
            )}
            <div className="min-w-0 space-y-4 p-3 @xl:p-4">
              <form
                ref={form}
                className="space-y-3"
                onKeyDown={(event) => {
                  if (
                    event.target instanceof HTMLTextAreaElement &&
                    event.key === "Enter" &&
                    (event.ctrlKey || event.metaKey)
                  ) {
                    event.preventDefault();
                    submit("run");
                  }
                }}
                onSubmit={(event) => {
                  event.preventDefault();
                  submit("run");
                }}
              >
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <label
                      className="text-sm font-medium"
                      htmlFor="query-draft"
                    >
                      SQL draft
                    </label>
                    <span className="hidden text-xs text-gray-600 dark:text-gray-300 @lg:inline">
                      Ctrl / ⌘ + Enter to run
                    </span>
                  </div>
                  <textarea
                    id="query-draft"
                    className="input block min-h-32 resize-y bg-gray-50 font-mono text-sm leading-6 dark:bg-gray-900"
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    rows={6}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                  />
                </div>
                <div className="grid max-w-md grid-cols-3 items-end gap-2 @xl:gap-3">
                  {fields.map(({ key, label, min, max }) => (
                    <label
                      key={key}
                      className="min-w-0 text-xs font-medium text-gray-700 dark:text-gray-300"
                    >
                      {label}
                      <input
                        required
                        type="number"
                        min={min}
                        max={max}
                        title={
                          key === "previewRows"
                            ? "Limits the displayed preview, not the rows processed."
                            : `Whole number from ${min} to ${max}`
                        }
                        value={options[key]}
                        onChange={(event) =>
                          setEditor({
                            draft,
                            options: { ...options, [key]: event.target.value },
                          })
                        }
                        className="input mt-1 px-2 py-1.5 text-sm"
                      />
                    </label>
                  ))}
                </div>
                {catalog.length > 0 && (
                  <OptimizerOptions
                    key={datasetKey(manifest)}
                    catalog={catalog}
                    presetId={preset?.id}
                    rangeLayout={options.rangeLayout}
                    open={options.optimizerOpen}
                    onOpenChange={(optimizerOpen) =>
                      setEditor({
                        draft,
                        options: { ...options, optimizerOpen },
                      })
                    }
                    text={options.optimizerText}
                    parsed={optimizer}
                    onChange={(optimizerText) =>
                      setEditor({
                        draft,
                        options: { ...options, optimizerText },
                      })
                    }
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    type="submit"
                    disabled={disabled}
                    leftIcon={<Play aria-hidden size={14} />}
                  >
                    Run
                  </Button>
                  <Button
                    size="sm"
                    type="button"
                    variant="secondary"
                    disabled={disabled}
                    onClick={() => submit("explain")}
                  >
                    Explain
                  </Button>
                  <Button
                    size="sm"
                    type="button"
                    variant="secondary"
                    disabled={disabled}
                    onClick={() => submit("analyze")}
                  >
                    Explain Analyze
                  </Button>
                  {__FULL_PLANS_ENABLED__ && simulation && (
                    <Button
                      size="sm"
                      variant="secondary"
                      type="button"
                      leftIcon={<MonitorPlay aria-hidden size={16} />}
                      className="bg-primary-50 text-primary-700 inset-ring inset-ring-primary-300 hover:bg-primary-100 focus:ring-primary-500 dark:bg-primary-950 dark:text-primary-200 dark:inset-ring-primary-600 dark:hover:bg-primary-900"
                      title="Simulate the predefined physical plan for this sample and data layout. No query execution is required."
                      onClick={() =>
                        navigate(exampleRoute("simulator", simulation), {
                          state: { navigationRequestId: crypto.randomUUID() },
                        })
                      }
                    >
                      {__CUSTOM_PLANS_ENABLED__
                        ? "Open plan lesson"
                        : "Simulate sample plan"}
                    </Button>
                  )}
                  {busy && (
                    <Button
                      size="sm"
                      type="button"
                      variant="danger"
                      onClick={cancel}
                      leftIcon={<Square aria-hidden size={12} />}
                    >
                      Cancel
                    </Button>
                  )}
                </div>
                <p className="text-xs text-gray-600 dark:text-gray-300">
                  Explain shows the plan without running the query. Explain
                  Analyze runs it and collects metrics.
                </p>
              </form>
              {busyElsewhere && (
                <p role="status">A query is running in another workspace.</p>
              )}
              {busy && (
                <p role="status" className="text-sm">
                  {status.action === "explain"
                    ? "Planning query…"
                    : "Running query…"}
                </p>
              )}
              {status.kind === "error" && (
                <p
                  role="alert"
                  className="max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200"
                >
                  {status.message}
                </p>
              )}
              {status.kind === "cancelled" && (
                <p role="status" className="text-sm">
                  Query cancelled.
                </p>
              )}
              {completed && (
                <QueryOutput
                  key={completed.run.request.id}
                  completed={completed}
                  previous={previous}
                  busy={busy}
                  engine={session.engine}
                  onSimulate={customEnabled ? onSimulate : undefined}
                  visualize={() =>
                    navigate(`${workspace}&view=plan`, {
                      state: {
                        fromQuery: true,
                        runId: completed.run.request.id,
                      },
                    })
                  }
                />
              )}
            </div>
          </div>
        </Card>
      </div>
      {planView &&
        (completed &&
        selectedId === completed.run.request.id &&
        planFor(completed.run)?.trim() ? (
          <QueryPlan key={selectedId} run={completed.run} previous={previous} />
        ) : (
          missingPlan
        ))}
    </>
  );
}
