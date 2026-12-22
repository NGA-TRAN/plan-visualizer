// Checked only during local staging. The default build needs no package.
import type { loadEngine } from "../src/features/query/engine";
import type * as runtime from "../build/query-engine/index.js";

type Host = Awaited<ReturnType<typeof loadEngine>>;
type Compatible<T extends Host> = T;
export type StagedEngine = Compatible<typeof runtime>;
