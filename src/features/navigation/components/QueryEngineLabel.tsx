const name = "Query Engine";
const status = "(Alpha)";

export const QUERY_ENGINE_LABEL = `${name} ${status}`;

export function QueryEngineLabel() {
  return (
    <>
      {name} <span className="text-red-700 dark:text-red-300">{status}</span>
    </>
  );
}
