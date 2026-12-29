export const QUERY_ROUTE = "/?tool=query";

type Tool = {
  id: "query" | "simulator";
  name: string;
  route: string;
  icon: string;
  packageName: string;
  packageUrl?: string;
};

export const optionalTools: Tool[] = [];
if (__LOCAL_QUERY_ENGINE__) {
  optionalTools.push({
    id: "query",
    name: "Query Engine",
    route: QUERY_ROUTE,
    icon: "database",
    packageName: "plan-query-engine",
  });
}
if (__SIMULATOR_ENABLED__) {
  optionalTools.push({
    id: "simulator",
    name: "Plan Simulator",
    route: "/?tool=simulator",
    icon: "play",
    packageName: "plan-simulator",
    packageUrl: "https://github.com/NGA-TRAN/plan-simulator",
  });
}

type LocationParts = Pick<Location, "pathname" | "search" | "hash">;

// Shared plans always open in the Visualizer, even with a tool in the URL.
export function activeTool({ pathname, search, hash }: LocationParts) {
  if (pathname !== "/" || hash.startsWith("#plan=")) return;
  const id = new URLSearchParams(search).get("tool");
  return optionalTools.find((tool) => tool.id === id);
}
