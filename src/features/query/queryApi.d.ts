// Type-only contract shared by the host and the independent browser checks.
// Building the Visualizer must not require the optional runtime.
type Field = { name: string; type: string; nullable: boolean };
type Rows = (string | null)[][];
type Column = { table: string; column: string };
export type OptimizerSettings = Record<string, number | boolean | undefined>;
export type OptimizerSetting = {
  name: string;
  key: string;
  description: string;
} & (
  | { type: "boolean"; default: boolean; constraints: Record<string, never> }
  | {
      type: "integer";
      default: number;
      constraints: { min: number; max: number };
    }
);

type Table = {
  name: string;
  fields: Field[];
  rowCount: number;
  partitions: { batchRows: number[] }[];
  preview: Rows;
  range?: { key: string; cuts: number[] };
  ordering: {
    scope: "partition" | "global";
    keys: { name: string; descending: boolean; nullsFirst: boolean }[];
  } | null;
};

export type DatasetLearning = Readonly<{
  order: number;
  focus: string;
  description: string;
  objectives: readonly string[];
}>;

export type DatasetManifest = {
  manifestVersion: 1;
  dataset: { id: string; version: string };
  label: string;
  learning?: DatasetLearning;
  presets: { id: string; label: string; sql: string; rangeLayout?: boolean }[];
  relationships: { from: Column; to: Column }[];
  tables: Table[];
  rangeTables?: Table[];
};

export type QueryRequest = {
  version: 1;
  id: string;
  action: "run" | "explain" | "analyze";
  sql: string;
  dataset: DatasetManifest["dataset"];
  settings: {
    targetPartitions: number;
    batchSize: number;
    rangeLayout?: boolean;
    optimizer?: OptimizerSettings;
  };
  previewRows: number;
  simulationInputs?: { version: 1 | 2 };
};

type SimulationUnavailable = {
  version: 1;
  status: "unavailable";
  reason:
    | "UNSUPPORTED_REQUEST"
    | "UNSUPPORTED_SOURCE"
    | "AMBIGUOUS_PLAN"
    | "NO_PHYSICAL_SCAN"
    | "METADATA_UNAVAILABLE"
    | "STALE_BINDING"
    | "ENGINE_DISPOSED";
  message: string;
  path?: number[];
};
type SimulationManifest = {
  version: 1;
  status: "available";
  bindingId: string;
  packageVersion: string;
  wasmFingerprint: string;
  planFingerprint: string;
  dataset: QueryRequest["dataset"] & { layout: "default"; fingerprint: string };
  effectiveSettings: QueryRequest["settings"] & {
    rangeLayout: false;
    optimizer: Record<string, boolean | number>;
  };
  scans: {
    path: number[];
    operator: "DataSourceExec";
    table: string;
    outputSchema: (Field & { sourceIndex: number })[];
    partitioning:
      | { kind: "unknown" | "roundRobin"; count: number }
      | { kind: "hash"; count: number; expressions: string[] };
    ordering:
      { expression: string; descending: boolean; nullsFirst: boolean }[] | null;
    fetch: number | null;
    partitions: {
      index: number;
      batches: {
        sourcePartition: number;
        sourceBatch: number;
        rowCount: number;
      }[];
    }[];
  }[];
};
type Immutable<T> = { readonly [K in keyof T]: Immutable<T[K]> };
export type ResolvedSimulationInputsV1 =
  | SimulationUnavailable
  | Immutable<
      SimulationManifest & {
        request: QueryRequest;
        engineVersion: string;
        physicalPlan: string;
        tables: {
          name: string;
          fields: Field[];
          partitions: { batches: (number | string | boolean | null)[][][] }[];
        }[];
      }
    >;

type SimulationValue = number | bigint | string | boolean | null;
type SimulationKey = { expression: string; outputIndex: number | null };
type SortKey = SimulationKey & { descending: boolean; nullsFirst: boolean };
type Distribution =
  | { kind: "unknown" | "roundRobin"; count: number }
  | {
      kind: "hash";
      count: number;
      expressions: string[];
      keys: SimulationKey[];
    }
  | {
      kind: "range";
      count: number;
      keys: SortKey[];
      splitPoints: SimulationValue[][];
      boundary: "equal-goes-right";
    };
type SimulationAggregateArgumentV2 =
  | { kind: "column"; inputIndex: number }
  | { kind: "literal"; type: string; value: SimulationValue }
  | { kind: "cast"; type: string; input: SimulationAggregateArgumentV2 }
  | {
      kind: "expression";
      expression: string;
      children: SimulationAggregateArgumentV2[];
    };
type SimulationNodeV2 = {
  path: number[];
  operator: string;
  outputSchema: Field[];
  partitioning: Distribution;
  ordering: { scope: "partition" | "global"; keys: SortKey[] } | null;
  aggregateMode?:
    | "Partial"
    | "PartialReduce"
    | "Final"
    | "FinalPartitioned"
    | "Single"
    | "SinglePartitioned";
  // Inputs index the immediate child's schema; state indices index this output.
  aggregateArguments?: SimulationAggregateArgumentV2[][];
  stateFieldIndices?: number[][];
};
type SimulationManifestV2 = Omit<
  SimulationManifest,
  "version" | "dataset" | "effectiveSettings" | "scans"
> & {
  version: 2;
  dataset: QueryRequest["dataset"] & {
    layout: "default" | "mixed" | "sorted-ranges";
    fingerprint: string;
  };
  effectiveSettings: Omit<
    SimulationManifest["effectiveSettings"],
    "rangeLayout"
  > & { rangeLayout: boolean };
  nodes: SimulationNodeV2[];
  scans: (Omit<
    SimulationManifest["scans"][number],
    "partitioning" | "ordering"
  > & {
    partitioning: Distribution;
    ordering: SortKey[] | null;
  })[];
};
type UnavailableV2 = Omit<SimulationUnavailable, "version"> & { version: 2 };
export type ResolvedSimulationInputsV2 =
  | UnavailableV2
  | Immutable<
      SimulationManifestV2 & {
        request: QueryRequest;
        engineVersion: string;
        physicalPlan: string;
        tables: {
          name: string;
          fields: Field[];
          partitions: { batches: SimulationValue[][][] }[];
          sourceRange?: {
            key: string;
            cuts: number[];
            boundary: "equal-goes-right";
          };
          sourceOrdering?: Table["ordering"];
        }[];
      }
    >;
export type ResolvedSimulationInputs =
  ResolvedSimulationInputsV1 | ResolvedSimulationInputsV2;

export type QueryRun = {
  version: 1;
  request: QueryRequest;
  engineVersion: string;
  status: "ok" | "error" | "cancelled";
  result?: {
    fields: Field[];
    rows: Rows;
    totalRows: number | null;
    truncated: boolean;
  };
  logicalPlan?: string;
  physicalPlan?: string;
  measuredPlan?: string;
  simulationInputs?:
    | SimulationManifest
    | SimulationUnavailable
    | SimulationManifestV2
    | UnavailableV2;
  diagnostics: string[];
};

export type Engine = {
  execute(request: QueryRequest): Promise<QueryRun>;
  resolveSimulationInputs?(run: QueryRun): Promise<ResolvedSimulationInputs>;
  cancel(id: string): void;
  dispose(): void;
};

export type Runtime = {
  apiVersion: 1;
  createQueryEngine(): Engine;
  listDatasets(): DatasetManifest[];
  listOptimizerSettings?(): OptimizerSetting[];
};
