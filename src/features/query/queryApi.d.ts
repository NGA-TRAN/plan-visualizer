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
    keys: { name: string; descending: boolean }[];
  } | null;
};

export type DatasetManifest = {
  manifestVersion: 1;
  dataset: { id: string; version: string };
  label: string;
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
};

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
  diagnostics: string[];
};

export type Engine = {
  execute(request: QueryRequest): Promise<QueryRun>;
  cancel(id: string): void;
  dispose(): void;
};

export type Runtime = {
  apiVersion: 1;
  createQueryEngine(): Engine;
  listDatasets(): DatasetManifest[];
  listOptimizerSettings?(): OptimizerSetting[];
};
