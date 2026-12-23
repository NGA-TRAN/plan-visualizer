import { ChevronRight, Link2, Plus, Table2 } from "lucide-react";
import type { DatasetManifest } from "./engine";
import { QueryTable } from "./QueryTable";

type Props = {
  manifest: DatasetManifest;
  rangeLayout: boolean;
  insert: (name: string) => void;
};

const insertStyle =
  "rounded px-1.5 py-1 text-primary-700 hover:bg-primary-100 dark:text-primary-300 dark:hover:bg-gray-700";

export function QueryCatalog({ manifest, insert, rangeLayout }: Props) {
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
      <p className="mb-2 text-xs text-gray-600 dark:text-gray-300">
        Insert a table or column at the cursor.
      </p>
      {tables.map((table, index) => (
        <details
          key={table.name}
          open={index === 0}
          className="group border-b border-gray-200 dark:border-gray-700"
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 py-2 font-medium">
            <ChevronRight
              aria-hidden
              size={14}
              className="group-open:rotate-90"
            />
            <Table2 aria-hidden size={15} />
            <code>{table.name}</code>
            <span className="ml-auto text-xs font-normal text-gray-600 dark:text-gray-300">
              {table.rowCount} rows
            </span>
          </summary>
          <div className="space-y-2 pb-3 text-xs">
            <button
              className={`${insertStyle} inline-flex items-center gap-1 font-medium`}
              onClick={() => insert(table.name)}
            >
              <Plus aria-hidden size={14} /> Insert {table.name}
            </button>
            <ul>
              {table.fields.map((field) => (
                <li key={field.name}>
                  <button
                    className={`${insertStyle} flex w-full flex-wrap items-center justify-between gap-x-2 text-left`}
                    onClick={() => insert(field.name)}
                    aria-label={`Insert ${table.name}.${field.name}`}
                  >
                    <code className="text-sm">{field.name}</code>
                    <span className="text-gray-600 dark:text-gray-300">
                      {field.type} · {field.nullable ? "nullable" : "not null"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="space-y-1 px-1.5 text-gray-600 dark:text-gray-300">
              <p>
                Input: {table.partitions.length}{" "}
                {table.partitions.length === 1 ? "partition" : "partitions"}
              </p>
              {table.range && table.ordering && (
                <>
                  <p>
                    Range key: <code>{table.range.key}</code>
                  </p>
                  <p>
                    Sorted by{" "}
                    {table.ordering.keys
                      .map((key) => key.name + (key.descending ? " DESC" : ""))
                      .join(", ")}
                  </p>
                </>
              )}
              {table.partitions.map(({ batchRows }, partition) =>
                table.range ? (
                  <details key={partition}>
                    <summary className="cursor-pointer">
                      P{partition} · [{table.range.cuts[partition - 1] ?? "−∞"},{" "}
                      {table.range.cuts[partition] ?? "∞"}) ·{" "}
                      {batchRows.reduce((n, rows) => n + rows, 0)} rows
                    </summary>
                    <p>
                      {batchRows.length} batches · Rows per batch:{" "}
                      {batchRows.join(", ")}
                    </p>
                  </details>
                ) : (
                  <p key={partition}>
                    {table.partitions.length > 1 && `P${partition} · `}
                    Rows per batch: {batchRows.join(", ") || "none"}
                  </p>
                ),
              )}
            </div>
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
      {manifest.relationships.map(({ from, to }) => (
        <div
          key={`${from.table}.${from.column}:${to.table}.${to.column}`}
          className="mt-3 flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300"
        >
          <Link2 size={15} aria-hidden className="shrink-0" />
          <code className="[overflow-wrap:anywhere]">
            {from.table}.{from.column} → {to.table}.{to.column}
          </code>
        </div>
      ))}
    </aside>
  );
}
