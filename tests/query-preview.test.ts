import assert from "node:assert/strict";
import test from "node:test";
import { loadQueryAssets } from "../tools/query-preview.ts";

test("preview needs an explicit archive and a trusted digest", () => {
  assert.throws(() => loadQueryAssets(undefined, undefined), /QUERY_ARCHIVE/);
  assert.throws(() => loadQueryAssets("missing", "bad"), /QUERY_SHA256/);
  assert.throws(
    () => loadQueryAssets("package.json", "0".repeat(64)),
    /mismatch/,
  );
});

test("only the teaching catalog and its runtime and notices can be served", () => {
  const { files, path } = loadQueryAssets(
    process.env.QUERY_ARCHIVE,
    process.env.QUERY_SHA256,
  );
  assert.equal(path, `query-engine/${process.env.QUERY_SHA256}/`);
  assert.deepEqual([...files.keys()].sort(), [
    "LICENSE.txt",
    "NOTICE.txt",
    "index.js",
    "plan_query_engine.js",
    "plan_query_engine_bg.wasm",
    "worker.js",
  ]);
  assert.match(
    files.get("LICENSE.txt")!.toString(),
    /Apache License\s+Version 2\.0/,
  );
  assert.match(
    files.get("NOTICE.txt")!.toString(),
    /Third-party notices — Query Engine/,
  );
  assert.match(files.get("NOTICE.txt")!.toString(), /Oliver Margetts/);
  assert.match(files.get("index.js")!.toString(), /bike-share/);
  assert.ok(!files.get("plan_query_engine_bg.wasm")!.includes("query_ipc"));
});
