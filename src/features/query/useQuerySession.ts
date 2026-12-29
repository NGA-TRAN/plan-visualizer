import { useEffect, useRef, useState } from "react";
import { prioritizePeakHours } from "./bikeShare";
import {
  loadEngine,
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
  initialSql: string;
};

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
        const preset = initialDataset?.presets.find(
          ({ id }) => id === "join-agg-sort",
        );
        if (!initialDataset || !preset) {
          throw new Error(
            "The catalog is missing Tiny shop v1 or its sample join query.",
          );
        }
        engine = runtime.createQueryEngine();
        setSession({
          engine,
          optimizerSettings,
          datasets: [
            initialDataset,
            ...datasets.filter((item) => item !== initialDataset),
          ],
          initialDataset,
          initialSql: preset.sql,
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
};

export function useQueryRunner(engine: Engine) {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [completed, setCompleted] = useState<CompletedQuery>();
  const active = useRef<string | undefined>(undefined);
  const sequence = useRef(0);

  useEffect(
    () => () => {
      active.current = undefined;
    },
    [],
  );

  async function execute(input: Omit<QueryRequest, "id" | "version">) {
    if (active.current) return;
    const id = `query-${Date.now()}-${++sequence.current}`;
    active.current = id;
    setStatus({ kind: "pending", action: input.action });
    const start = performance.now();
    try {
      const run = await engine.execute({ ...input, id, version: 1 });
      if (active.current !== id) return;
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
        setCompleted({ run, elapsedMs: performance.now() - start });
        setStatus({ kind: "success" });
      } else if (run.status === "cancelled") {
        setStatus({ kind: "cancelled" });
      } else {
        setStatus({
          kind: "error",
          message: run.diagnostics.join("\n") || "Query failed.",
        });
      }
    } catch (cause) {
      if (active.current === id) {
        setStatus({
          kind: "error",
          message: cause instanceof Error ? cause.message : "Query failed.",
        });
      }
    } finally {
      if (active.current === id) active.current = undefined;
    }
  }

  function cancel() {
    const id = active.current;
    if (!id) return;
    // Invalidate before cancelling: a late reply must not replace the last success.
    active.current = undefined;
    engine.cancel(id);
    setStatus({ kind: "cancelled" });
  }

  function reset() {
    cancel();
    setCompleted(undefined);
    setStatus({ kind: "idle" });
  }

  return { status, completed, execute, cancel, reset };
}
