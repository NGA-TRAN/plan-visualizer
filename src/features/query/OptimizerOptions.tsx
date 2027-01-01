import { useState } from "react";
import type { OptimizerSetting } from "./engine";
import type { parseOptimizer } from "./optimizer";

type Props = {
  catalog: OptimizerSetting[];
  presetId?: string;
  rangeLayout: boolean;
  text: string;
  parsed: ReturnType<typeof parseOptimizer>;
  onChange: (text: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function SettingsReference({ catalog }: { catalog: OptimizerSetting[] }) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const matches = catalog.filter(
    ({ key, description }) =>
      key.includes(term) || description.toLowerCase().includes(term),
  );
  return (
    <details className="min-w-0 flex-1 [overflow-wrap:anywhere] open:basis-full">
      <summary className="cursor-pointer">Supported settings</summary>
      <p className="my-1">
        DataFusion {__QUERY_DATAFUSION_VERSION__} defaults · {catalog.length}{" "}
        settings
      </p>
      {catalog.length > 5 && (
        <input
          type="search"
          className="input my-1 px-2 py-1 text-xs"
          aria-label="Filter settings by name or description"
          placeholder="Filter by name or description"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
      )}
      <ul
        aria-label="Supported settings"
        className="max-h-60 divide-y divide-gray-200 overflow-auto dark:divide-gray-700"
      >
        {matches.map((setting) => (
          <li key={setting.key} className="py-1.5">
            <code>
              {setting.name} = {String(setting.default)}
            </code>
            <span className="ml-2 text-gray-600 dark:text-gray-300">
              {setting.type === "boolean"
                ? "boolean"
                : `integer · ${setting.constraints.min} to ${setting.constraints.max}`}
            </span>
            {setting.description && (
              <p className="mt-1 text-gray-600 dark:text-gray-300">
                {setting.description}
              </p>
            )}
          </li>
        ))}
      </ul>
      {!matches.length && <p>No matching settings.</p>}
    </details>
  );
}

export function OptimizerOptions({
  catalog,
  presetId,
  rangeLayout,
  text,
  parsed: { values, error },
  onChange,
  open,
  onOpenChange,
}: Props) {
  const count = Object.keys(values).length;
  return (
    <details
      open={open}
      onToggle={(event) => {
        if (open !== event.currentTarget.open)
          onOpenChange(event.currentTarget.open);
      }}
      className="rounded-lg border border-gray-200 px-3 py-2 text-xs dark:border-gray-700"
    >
      <summary className="cursor-pointer font-medium">
        DataFusion optimizer ·{" "}
        {error ? (
          <span className="text-red-700 dark:text-red-300">
            Invalid settings
          </span>
        ) : count ? (
          `${count} ${count === 1 ? "override" : "overrides"}`
        ) : (
          "defaults"
        )}
      </summary>
      <div className="mt-1.5 space-y-1">
        <p id="optimizer-help" className="text-gray-600 dark:text-gray-300">
          One <code>name = value</code> per line. The{" "}
          <code>datafusion.optimizer.</code> prefix is optional.
        </p>
        <textarea
          className="input block resize-y bg-gray-50 px-2 py-1.5 font-mono text-xs leading-5 dark:bg-gray-900"
          aria-label="Optimizer settings"
          aria-invalid={!!error}
          aria-describedby={
            error ? "optimizer-help optimizer-error" : "optimizer-help"
          }
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          rows={Math.min(6, Math.max(2, text.split("\n").length))}
          placeholder="name = value"
          value={text}
          onChange={(event) => onChange(event.target.value)}
        />
        {error ? (
          <p
            id="optimizer-error"
            role="alert"
            className="text-red-700 [overflow-wrap:anywhere] dark:text-red-300"
          >
            {error}
          </p>
        ) : rangeLayout &&
          values.repartition_file_scans === false &&
          values.preserve_file_partitions === 4 ? (
          <p className="text-gray-700 dark:text-gray-200">
            Keep the four sorted ranges even when the target is higher.
          </p>
        ) : presetId === "hourly-peak" &&
          values.subset_repartition_threshold === 0 ? (
          <p className="text-gray-700 dark:text-gray-200">
            {rangeLayout
              ? "A zero threshold lets DataFusion use station ranges when grouping by station and hour."
              : "The same threshold is used for both layouts. Mixed partitions still need to shuffle counts by station and hour."}
          </p>
        ) : (
          rangeLayout &&
          values.hash_join_single_partition_threshold === 0 && (
            <p className="text-gray-700 dark:text-gray-200">
              With sorted station ranges, a zero byte threshold lets the peak
              hour join use matching partitions instead of collecting stations
              into one.
            </p>
          )
        )}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <SettingsReference catalog={catalog} />
          <button
            type="button"
            className="underline"
            onClick={() => onChange("")}
          >
            DataFusion defaults
          </button>
        </div>
      </div>
    </details>
  );
}
