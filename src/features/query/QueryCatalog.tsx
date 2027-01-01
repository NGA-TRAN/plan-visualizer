import { ChevronRight, Link2, Table2 } from "lucide-react";
import type { DatasetManifest } from "./engine";
import { QueryTable } from "./QueryTable";

type Props = {
  manifest: DatasetManifest;
  rangeLayout: boolean;
};

const number = new Intl.NumberFormat("en-US");

function partitionRange(cuts: number[], index: number) {
  const lower = cuts[index - 1];
  const upper = cuts[index];
  if (lower === undefined)
    return upper === undefined ? "all values" : `< ${upper}`;
  return upper === undefined ? `≥ ${lower}` : `${lower} to < ${upper}`;
}

// Compact a run of equal batches, including a possible short final batch.
function batchSizes(rows: number[]) {
  if (rows.length > 4 && rows.slice(0, -1).every((size) => size === rows[0])) {
    const last = rows[rows.length - 1];
    const size = number.format(rows[0]);
    return last === rows[0]
      ? `${rows.length} × ${size}`
      : `${rows.length - 1} × ${size} + ${number.format(last)}`;
  }
  return rows.map((size) => number.format(size)).join(", ");
}

function TableLayout({
  table,
  showSource,
}: {
  table: DatasetManifest["tables"][number];
  showSource: boolean;
}) {
  const { range, ordering, partitions } = table;
  const batches = partitions.flatMap(({ batchRows }) => batchRows);
  return (
    <div className="space-y-1 border-t border-gray-200 px-1.5 pt-2 leading-relaxed tabular-nums dark:border-gray-700">
      {showSource && (
        <p>
          <span className="font-medium">Source layout</span> ·{" "}
          {number.format(batches.length)}{" "}
          {batches.length === 1 ? "batch" : "batches"}
          {batches.length > 0 &&
            ` · up to ${number.format(Math.max(...batches))} rows per batch`}
        </p>
      )}
      {range ? (
        <p>
          <span className="text-gray-600 dark:text-gray-300">
            Range partitioned by{" "}
          </span>
          <code>{range.key}</code>
        </p>
      ) : partitions.length > 1 ? (
        <p className="text-gray-600 dark:text-gray-300">
          {ordering
            ? "No partition key declared"
            : "No partition key or sort order declared"}
        </p>
      ) : null}
      {ordering ? (
        <p>
          <span className="block text-gray-600 dark:text-gray-300">
            {ordering.scope === "partition"
              ? "Sorted within each partition"
              : "Sorted across the table"}
          </span>
          <code className="[overflow-wrap:anywhere]">
            {ordering.keys
              .map(
                ({ name, descending }) =>
                  `${name} ${descending ? "DESC" : "ASC"}`,
              )
              .join(", ")}
          </code>
        </p>
      ) : (
        (range || partitions.length === 1) && (
          <p className="text-gray-600 dark:text-gray-300">
            No sort order declared
          </p>
        )
      )}
      <details aria-label={`${table.name} partition details`}>
        <summary className="cursor-pointer py-1 font-medium text-primary-700 dark:text-primary-300">
          Partition details
        </summary>
        {range && (
          <p className="text-gray-600 dark:text-gray-300">
            Ranges for <code>{range.key}</code>
          </p>
        )}
        <ul className="divide-y divide-gray-200 dark:divide-gray-700">
          {partitions.map(({ batchRows }, index) => {
            const rows = batchRows.reduce((total, size) => total + size, 0);
            return (
              <li key={index} className="py-1.5">
                <div className="flex flex-wrap justify-between gap-x-2">
                  <code>
                    P{index}
                    {range && ` · ${partitionRange(range.cuts, index)}`}
                  </code>
                  <span>
                    {number.format(rows)} {rows === 1 ? "row" : "rows"}
                  </span>
                </div>
                <p className="text-gray-600 dark:text-gray-300">
                  {batchRows.length}{" "}
                  {batchRows.length === 1 ? "batch" : "batches"}
                  {batchRows.length > 1 && ` · ${batchSizes(batchRows)} rows`}
                </p>
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}

export function QueryCatalog({ manifest, rangeLayout }: Props) {
  const tables =
    rangeLayout && manifest.rangeTables
      ? manifest.rangeTables
      : manifest.tables;
  return (
    <aside
      id="query-catalog"
      aria-label="Schema"
      className="min-w-0 border-b border-gray-200 bg-gray-50 p-3 text-sm dark:border-gray-700 dark:bg-gray-900/50 @2xl:max-h-[max(16rem,calc(100dvh-16rem))] @2xl:overflow-auto @2xl:border-r @2xl:border-b-0"
    >
      {tables.map((table) => (
        <details
          key={table.name}
          className="group border-b border-gray-200 dark:border-gray-700"
        >
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 py-2 font-medium">
            <span className="inline-flex items-center gap-1.5">
              <ChevronRight
                aria-hidden
                size={14}
                className="group-open:rotate-90"
              />
              <Table2 aria-hidden size={15} />
              <code>{table.name}</code>
            </span>
            <span className="ml-auto text-xs font-normal text-gray-600 tabular-nums dark:text-gray-300">
              {number.format(table.rowCount)}{" "}
              {table.rowCount === 1 ? "row" : "rows"} ·{" "}
              {table.partitions.length}{" "}
              {table.partitions.length === 1 ? "partition" : "partitions"}
            </span>
          </summary>
          <div className="space-y-2 pb-3 text-xs">
            <ul>
              {table.fields.map((field) => (
                <li
                  key={field.name}
                  className="flex flex-wrap items-center justify-between gap-x-2 px-1.5 py-1"
                >
                  <code className="text-sm">{field.name}</code>
                  <span className="text-gray-600 dark:text-gray-300">
                    {field.type} · {field.nullable ? "nullable" : "not null"}
                  </span>
                </li>
              ))}
            </ul>
            <TableLayout table={table} showSource={!!manifest.learning} />
            <details>
              <summary className="cursor-pointer px-1.5 py-1 font-medium">
                Sample data
              </summary>
              <QueryTable
                label={`${table.name} sample data`}
                fields={table.fields}
                rows={table.preview}
                sample
              />
            </details>
          </div>
        </details>
      ))}
      {manifest.relationships.length > 0 && (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 py-2 font-medium">
            <ChevronRight
              aria-hidden
              size={14}
              className="group-open:rotate-90"
            />
            <Link2 aria-hidden size={15} />
            Relationships ({manifest.relationships.length})
          </summary>
          <ul className="space-y-2 px-1.5 pb-2 text-xs text-gray-600 dark:text-gray-300">
            {manifest.relationships.map(({ from, to }) => (
              <li key={`${from.table}.${from.column}:${to.table}.${to.column}`}>
                <code className="[overflow-wrap:anywhere]">
                  {from.table}.{from.column} → {to.table}.{to.column}
                </code>
              </li>
            ))}
          </ul>
        </details>
      )}
    </aside>
  );
}
