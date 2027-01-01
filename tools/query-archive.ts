import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

export const dataFusionVersion = "56.0.0";

export type Approval = {
  version: string;
  url: string;
  sha256: string;
  simulationInputs?: 2;
  rights: {
    decision: string;
    approvedSha256: string;
    browserUseAndCaching: boolean;
    publicReleaseAndForks: boolean;
    datasetsAndPresets: boolean;
    licenseSha256: string;
    noticeSha256: string;
  };
};

const digest = /^[a-f0-9]{64}$/;
const sha256 = (data: Buffer) =>
  createHash("sha256").update(data).digest("hex");

export function checkApproval({ version, url, sha256, rights }: Approval) {
  assert.match(version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  assert.equal(
    url,
    `https://registry.npmjs.org/plan-query-engine/-/plan-query-engine-${version}.tgz`,
    "Expected an exact plan-query-engine npm tarball",
  );
  assert.match(sha256, digest);
  assert(rights?.decision.trim(), "Missing rights decision");
  assert.equal(
    rights.approvedSha256,
    sha256,
    "Approval is for different bytes",
  );
  assert.equal(rights.browserUseAndCaching, true);
  assert.equal(rights.publicReleaseAndForks, true);
  assert.equal(rights.datasetsAndPresets, true);
  assert.match(rights.licenseSha256, digest);
  assert.match(rights.noticeSha256, digest);
}

export const runtime = [
  "index.js",
  "worker.js",
  "plan_query_engine.js",
  "plan_query_engine_bg.wasm",
];

// Only a small, allowlisted POSIX ustar subset. Never extract paths to disk or
// execute package code. Reject aliases, extensions (including PAX/GNU path
// overrides), links, duplicate entries and data after the end marker.
export function unpackUstar(
  input: Buffer,
  prefix: string,
  members: string[],
  maxOutputLength: number,
  optional: string[] = [],
) {
  const expected = new Set([...members, ...optional]);
  const data = gunzipSync(input, { maxOutputLength });
  const files = new Map<string, Buffer>();
  const block = 512;
  const zero = Buffer.alloc(block);
  let pos = 0;
  while (pos + block <= data.length) {
    const h = data.subarray(pos, pos + block);
    if (h.equals(zero)) break;
    assert.equal(h.toString("latin1", 257, 265), "ustar\0" + "00");
    assert.equal(h[156], 48, "Expected regular file");
    assert(
      h.subarray(157, 257).every((b) => b === 0),
      "Unexpected link",
    );
    assert(
      h.subarray(345).every((b) => b === 0),
      "Unexpected prefix",
    );
    const name = h.toString("latin1", 0, 100).replace(/\0+$/, "");
    const key = name.slice(prefix.length);
    assert(
      name.startsWith(prefix) && expected.delete(key),
      `Unexpected member: ${name}`,
    );
    const octal = (start: number, end: number) => {
      const text = h.toString("latin1", start, end).replace(/[\0 ]+$/, "");
      assert.match(text, /^[0-7]+$/);
      return parseInt(text, 8);
    };
    const sum = h.reduce((n, b, i) => n + (i >= 148 && i < 156 ? 32 : b), 0);
    assert.equal(octal(148, 156), sum, "Invalid tar header checksum");
    const size = octal(124, 136);
    pos += block;
    assert(size > 0 && pos + size <= data.length, `Invalid size for ${key}`);
    files.set(key, data.subarray(pos, pos + size));
    const next = pos + Math.ceil(size / block) * block;
    assert(data.subarray(pos + size, next).every((b) => b === 0));
    pos = next;
  }
  for (const name of optional) expected.delete(name);
  assert.equal(expected.size, 0, `Missing members: ${[...expected]}`);
  assert(data.length % block === 0 && data.length >= pos + 2 * block);
  assert(
    data.subarray(pos).every((b) => b === 0),
    "Unexpected trailing data",
  );
  return files;
}

// Release-format candidates can be verified locally without claiming rights
// approval. Only verifyArchive checks approval for a Pages release.
type Candidate = {
  version: string;
  sha256: string;
  simulationInputs?: 2;
  licenseSha256: string;
  noticeSha256: string;
};

function readPackage(input: Buffer, expected: string, pin?: Candidate) {
  assert(input.length <= 64 * 1024 * 1024, "Archive too large");
  assert.equal(sha256(input), expected, "Archive digest mismatch");
  const files = unpackUstar(
    input,
    "package/",
    [
      ...runtime,
      "index.d.ts",
      "queryApi.d.ts",
      "package.json",
      "manifest.json",
      "LICENSE",
      "NOTICE",
    ],
    96 * 1024 * 1024,
    ["README.md"], // Required except on alpha.1, checked below.
  );
  const text = (name: string) =>
    new TextDecoder("utf-8", { fatal: true }).decode(files.get(name));
  const pkg = JSON.parse(text("package.json"));
  assert.equal(pkg.name, "plan-query-engine");
  assert.match(pkg.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  assert.equal(
    files.has("README.md"),
    pkg.version !== "0.1.0-alpha.1",
    "Unexpected README.md layout for this version",
  );
  assert.equal(pkg.license, "Apache-2.0");
  assert.equal(pkg.type, "module");
  assert.equal(pkg.main, "./index.js");
  assert.equal(pkg.types, "./index.d.ts");
  const manifest = JSON.parse(text("manifest.json"));
  if (pin) {
    assert.equal(pkg.version, pin.version);
    assert(
      pkg.private === undefined || pkg.private === false,
      "Private npm package",
    );
    assert.equal(manifest.distribution, "public");
    assert.equal(manifest.version, pin.version);
  } else {
    assert.equal(pkg.private, true, "Expected a private preview package");
    assert.equal(manifest.distribution, undefined);
  }
  assert.equal(manifest.apiVersion, 1);
  assert.equal(manifest.datafusion, dataFusionVersion);
  // Never infer a public catalog expansion from the downloaded manifest.
  const mediumShop = pin
    ? pin.simulationInputs === 2
    : pkg.version === "0.1.0-alpha.4.simulation.7";
  assert.deepEqual(manifest.datasets, [
    { id: "tiny-shop", version: "1" },
    { id: "bike-share", version: "1" },
    ...(mediumShop ? [{ id: "medium-shop", version: "1" }] : []),
  ]);

  const license = files.get("LICENSE")!;
  const notice = files.get("NOTICE")!;
  if (pin) {
    assert.equal(sha256(license), pin.licenseSha256, "LICENSE mismatch");
    assert.equal(sha256(notice), pin.noticeSha256, "NOTICE mismatch");
  }
  assert(
    /Apache License\s+Version 2\.0/.test(text("LICENSE")),
    "Expected Apache-2.0 LICENSE",
  );
  assert(
    text("NOTICE").startsWith("Plan Query Engine"),
    "Missing engine NOTICE",
  );
  for (const name of ["LICENSE", "NOTICE"]) {
    assert.doesNotMatch(
      text(name),
      /private\s+local\s+evaluation|not for redistribution/i,
    );
  }
  assert.match(text("NOTICE"), /Apache DataFusion/);
  const output = new Map<string, Buffer>();
  for (const name of runtime) {
    const bytes = files.get(name)!;
    for (const marker of [
      "tpch-0.001",
      "query_ipc",
      "run_sql",
      "sourceMappingURL=",
    ]) {
      assert(!bytes.includes(marker), `Unexpected ${marker} in ${name}`);
    }
    output.set(name, bytes);
  }
  output.set("LICENSE.txt", license);
  output.set("NOTICE.txt", Buffer.from("\uFEFF" + text("NOTICE")));
  return {
    files: output,
    version: pkg.version as string,
    declarations: new Map([
      ["index.d.ts", files.get("index.d.ts")!],
      ["queryApi.d.ts", files.get("queryApi.d.ts")!],
    ]),
  };
}

export function verifyPreview(input: Buffer, expected: string) {
  return readPackage(input, expected);
}

export function verifyCandidate(input: Buffer, candidate: Candidate) {
  return readPackage(input, candidate.sha256, candidate);
}

export function verifyArchive(pin: Approval, input: Buffer) {
  checkApproval(pin);
  return verifyCandidate(input, {
    version: pin.version,
    sha256: pin.sha256,
    simulationInputs: pin.simulationInputs,
    licenseSha256: pin.rights.licenseSha256,
    noticeSha256: pin.rights.noticeSha256,
  }).files;
}
