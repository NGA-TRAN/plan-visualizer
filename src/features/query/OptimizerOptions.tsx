import type { OptimizerSettings } from "./engine";

const thresholds = [
  ["hash_join_single_partition_threshold", "Build size (bytes)", 4194304],
  ["hash_join_single_partition_threshold_rows", "Build size (rows)", 131072],
  ["subset_repartition_threshold", "Minimum partitions for group-key reuse", 4],
  ["preserve_file_partitions", "Minimum file partitions to preserve", 0],
] as const;

export const rangeOptimizer: OptimizerSettings = {
  hash_join_single_partition_threshold: 0,
  hash_join_single_partition_threshold_rows: 0,
  subset_repartition_threshold: 0,
  preserve_file_partitions: 1,
  enable_round_robin_repartition: false,
};

export function sameOptimizer(
  a: OptimizerSettings = {},
  b: OptimizerSettings = {},
) {
  return (
    thresholds.every(([key]) => a[key] === b[key]) &&
    a.enable_round_robin_repartition === b.enable_round_robin_repartition
  );
}

type Props = {
  range: boolean;
  values: OptimizerSettings;
  onLayout: (range: boolean) => void;
  onChange: (optimizer: OptimizerSettings) => void;
};

export function OptimizerOptions({ range, values, onLayout, onChange }: Props) {
  const count = Object.values(values).filter(
    (value) => value !== undefined,
  ).length;
  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-3 text-xs dark:border-gray-700">
      <label className="flex flex-wrap items-center gap-2 font-medium">
        Input layout
        <select
          className="input w-auto max-w-full py-1"
          value={range ? "ranges" : "original"}
          onChange={(e) => onLayout(e.target.value === "ranges")}
        >
          <option value="original">Original batches</option>
          <option value="ranges">4 sorted station ranges</option>
        </select>
      </label>
      {range && (
        <p className="text-gray-600 dark:text-gray-300">
          Rides and stations share the same station boundaries. Rides are also
          sorted by hour within each station.
        </p>
      )}
      <details>
        <summary className="cursor-pointer font-medium">
          DataFusion optimizer ·{" "}
          {count
            ? `${count} ${count === 1 ? "override" : "overrides"}`
            : "defaults"}
        </summary>
        <div className="mt-3 space-y-2">
          <p>
            Names below follow <code>datafusion.optimizer.</code> Blank values
            use the 56.0.0 defaults shown.
          </p>
          {thresholds.map(([key, label, fallback]) => (
            <label
              key={key}
              className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-2"
            >
              <span>
                {label}
                <code className="block text-gray-600 [overflow-wrap:anywhere] dark:text-gray-300">
                  {key}
                </code>
              </span>
              <input
                className="input px-2 py-1"
                aria-label={key}
                type="number"
                min="0"
                max="4294967295"
                step="1"
                value={values[key] ?? ""}
                placeholder={String(fallback)}
                onChange={(e) =>
                  onChange({
                    ...values,
                    [key]:
                      e.target.value === ""
                        ? undefined
                        : e.target.valueAsNumber,
                  })
                }
              />
            </label>
          ))}
          <label className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-2">
            <span>
              Round-robin repartition
              <code className="block text-gray-600 [overflow-wrap:anywhere] dark:text-gray-300">
                enable_round_robin_repartition
              </code>
            </span>
            <select
              aria-label="enable_round_robin_repartition"
              className="input px-1 py-1"
              value={values.enable_round_robin_repartition?.toString() ?? ""}
              onChange={(e) =>
                onChange({
                  ...values,
                  enable_round_robin_repartition:
                    e.target.value === ""
                      ? undefined
                      : e.target.value === "true",
                })
              }
            >
              <option value="">Auto (true)</option>
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="underline"
              onClick={() => onChange(rangeOptimizer)}
            >
              Range settings
            </button>
            <button
              type="button"
              className="underline"
              onClick={() => onChange({})}
            >
              DataFusion defaults
            </button>
          </div>
          <p>
            Settings affect planning, not the input layout. Use Explain to check
            what DataFusion chose.
          </p>
        </div>
      </details>
    </div>
  );
}
