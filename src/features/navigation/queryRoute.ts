export const QUERY_ROUTE = "/?tool=query";

export function isQueryRoute({ pathname, search, hash }: LocationParts) {
  return (
    pathname === "/" &&
    !hash.startsWith("#plan=") &&
    new URLSearchParams(search).get("tool") === "query"
  );
}

type LocationParts = Pick<Location, "pathname" | "search" | "hash">;
