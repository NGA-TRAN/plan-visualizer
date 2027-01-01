import { useEffect, useRef, useState } from "react";
import { prioritizePeakHours } from "./bikeShare";
import {
  loadEngine,
  type DatasetLearning,
  type DatasetManifest,
  type Engine,
  type OptimizerSetting,
  type QueryRequest,
  type QueryRun,
} from "./engine";

export type Session = {
  engine: Engine;
  datasets: DatasetManifest[];
  optimizerSettings?: OptimizerSetting[];
  initialDataset: DatasetManifest;
};

function introductorySamplesFirst(manifest: DatasetManifest) {
  const order = ["scan", "scan-filter", "scan-filter-project"];
  const rank = (id: string) => {
    const index = order.indexOf(id);
    return index === -1 ? order.length : index;
  };
  return {
    ...manifest,
    presets: [...manifest.presets].sort((a, b) => rank(a.id) - rank(b.id)),
  };
}

export function useQuerySession() {
  const [attempt, setAttempt] = useState(0);
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState<{ detail?: string }>();

  useEffect(() => {
    let disposed = false;
    let engine: Engine | undefined;

    async function initialize() {
      try {
        const runtime = await loadEngine(attempt);
        if (disposed) return;
        const datasets = runtime.listDatasets().map(prioritizePeakHours);
        // API v1 builds before alpha.3 have no catalog. Listing settings
        // must not start a worker or fetch the WASM runtime.
        const optimizerSettings = runtime.listOptimizerSettings?.();
        const initialDataset = datasets.find(
          ({ dataset }) =>
            dataset.id === "tiny-shop" && dataset.version === "1",
        );
        if (!initialDataset?.presets.length) {
          throw new Error(
            "The catalog is missing Tiny shop v1 or its sample queries.",
          );
        }
        engine = runtime.createQueryEngine();
        // Order samples before the editor picks the first one as its draft.
        const tinyShop =
          __CUSTOM_PLANS_ENABLED__ &&
          typeof engine.resolveSimulationInputs === "function"
            ? introductorySamplesFirst(initialDataset)
            : initialDataset;
        // Teaching order is independent of catalog order and draft identity.
        // Older catalogs have no guidance; keep their Tiny-first ordering.
        const ordered = [
          tinyShop,
          ...datasets.filter((item) => item !== initialDataset),
        ].sort(
          (a, b) =>
            (a.learning?.order ?? Infinity) - (b.learning?.order ?? Infinity),
        );
        setSession({
          engine,
          optimizerSettings,
          datasets: ordered,
          initialDataset: tinyShop,
        });
      } catch (cause) {
        if (!disposed) {
          // A rejected dynamic import exposes the internal module URL.
          // Keep actionable catalog/version errors, not browser diagnostics.
          setError({
            detail:
              cause instanceof Error && !(cause instanceof TypeError)
                ? cause.message
                : undefined,
          });
        }
      }
    }

    void initialize();
    return () => {
      disposed = true;
      engine?.dispose();
    };
  }, [attempt]);

  function retry() {
    setError(undefined);
    setAttempt((previous) => previous + 1);
  }
  return { session, error, retry };
}

type Status =
  | { kind: "idle" | "success" | "cancelled" }
  | { kind: "pending"; action: QueryRequest["action"] }
  | { kind: "error"; message: string };

export type CompletedQuery = {
  run: QueryRun;
  elapsedMs: number;
  learning?: DatasetLearning;
};

type Output = { status: Status; completed?: CompletedQuery };

// One engine and at most one in-flight request. The initiating workspace
// owns the response even if navigation changes the visible editor meanwhile.
export function useQueryRunner(
  { engine, datasets }: Session,
  workspace: string,
) {
  const [outputs, setOutputs] = useState(new Map<string, Output>());
  const active = useRef<{ id: string; workspace: string } | undefined>(
    undefined,
  );
  const sequence = useRef(0);
  const { status, completed }: Output = outputs.get(workspace) ?? {
    status: { kind: "idle" },
  };
  const busyElsewhere = [...outputs].some(
    ([key, output]) => key !== workspace && output.status.kind === "pending",
  );

  function update(status: Status, result?: CompletedQuery) {
    setOutputs((previous) =>
      new Map(previous).set(workspace, {
        status,
        completed: result ?? previous.get(workspace)?.completed,
      }),
    );
  }

  useEffect(
    () => () => {
      active.current = undefined;
    },
    [],
  );

  async function execute(input: Omit<QueryRequest, "id" | "version">) {
    if (active.current) return;
    const id = `query-${Date.now()}-${++sequence.current}`;
    active.current = { id, workspace };
    update({ kind: "pending", action: input.action });
    const start = performance.now();
    try {
      const run = await engine.execute({ ...input, id, version: 1 });
      if (active.current?.id !== id) return;
      if (
        run.request.id !== id ||
        run.request.dataset.id !== input.dataset.id ||
        run.request.dataset.version !== input.dataset.version
      ) {
        throw new Error(
          "The engine returned a different query. Please try again.",
        );
      }
      if (run.status === "ok") {
        // Bind guidance to the completed dataset, not the editor at click time.
        const learning = datasets.find(
          ({ dataset }) =>
            dataset.id === run.request.dataset.id &&
            dataset.version === run.request.dataset.version,
        )?.learning;
        update(
          { kind: "success" },
          {
            run,
            elapsedMs: performance.now() - start,
            learning:
              learning &&
              Object.freeze({
                ...learning,
                objectives: Object.freeze([...learning.objectives]),
              }),
          },
        );
      } else if (run.status === "cancelled") {
        update({ kind: "cancelled" });
      } else {
        update({
          kind: "error",
          message: run.diagnostics.join("\n") || "Query failed.",
        });
      }
    } catch (cause) {
      if (active.current?.id === id) {
        update({
          kind: "error",
          message: cause instanceof Error ? cause.message : "Query failed.",
        });
      }
    } finally {
      if (active.current?.id === id) active.current = undefined;
    }
  }

  function cancel() {
    if (active.current?.workspace !== workspace) return;
    const { id } = active.current;
    // Invalidate before cancelling: a late reply must not replace the last success.
    active.current = undefined;
    engine.cancel(id);
    update({ kind: "cancelled" });
  }

  function reset() {
    cancel();
    setOutputs((previous) => {
      const next = new Map(previous);
      next.delete(workspace);
      return next;
    });
  }

  return { status, completed, busyElsewhere, execute, cancel, reset };
}
