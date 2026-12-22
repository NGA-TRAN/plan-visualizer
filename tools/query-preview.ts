import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { verifyPreview } from "./query-archive.ts";

// Local preview only. Pin the exact bytes before reading any archive members.
// Never unpack into public/, execute the package, or publish its metadata.
export function loadQueryAssets(archive?: string, digest?: string) {
  assert(archive, "QUERY_ARCHIVE must name a local plan-query-engine tarball");
  assert(digest && /^[a-f0-9]{64}$/.test(digest), "Invalid QUERY_SHA256");
  const stat = statSync(archive);
  assert(stat.isFile() && stat.size <= 64 * 1024 * 1024, "Invalid archive");
  const bundle = verifyPreview(readFileSync(archive), digest);
  return { path: `query-engine/${digest}/`, ...bundle };
}
