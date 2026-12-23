import { memo, useState } from "react";
import { Button } from "@/shared/components";
import type { QueryRun } from "./engine";

type Props = Pick<NonNullable<QueryRun["result"]>, "fields" | "rows"> & {
  label: string;
  sample?: boolean;
};

// The engine bounds the preview, but even a valid preview can have 10,000 rows.
const PAGE_SIZE = 100;

export const QueryTable = memo(function QueryTable({
  fields,
  rows,
  label,
  sample,
}: Props) {
  const [start, setStart] = useState(0);
  const end = Math.min(start + PAGE_SIZE, rows.length);
  const cell = sample ? "px-1.5 py-1 text-xs" : "px-3 py-2 text-sm";

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700">
      <div key={start} className="max-h-72 overflow-auto" tabIndex={0}>
        <table
          aria-label={label}
          className="w-full text-left font-mono tabular-nums"
        >
          <thead className="sticky top-0 bg-gray-100 dark:bg-gray-900">
            <tr>
              {fields.map((field, index) => (
                <th key={index} scope="col" className={cell}>
                  {field.name}
                  {!sample && (
                    <span className="block whitespace-nowrap font-sans text-xs font-normal text-gray-600 dark:text-gray-300">
                      {field.type} · {field.nullable ? "nullable" : "not null"}
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
            {rows.slice(start, end).map((row, index) => (
              <tr
                key={index}
                className="hover:bg-primary-50 dark:hover:bg-gray-700"
              >
                {row.map((value, column) => (
                  <td
                    key={column}
                    aria-label={value === null ? "SQL NULL" : undefined}
                    className={`${cell} whitespace-pre`}
                  >
                    {value === null ? (
                      <i className="text-gray-600 dark:text-gray-300">NULL</i>
                    ) : (
                      value
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 p-2 text-xs dark:border-gray-700">
          <span role="status">
            {start + 1}–{end} of {rows.length} preview rows
          </span>
          <div>
            <Button
              size="sm"
              variant="ghost"
              disabled={!start}
              onClick={() => setStart(start - PAGE_SIZE)}
            >
              Prev
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={end === rows.length}
              onClick={() => setStart(end)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
});
