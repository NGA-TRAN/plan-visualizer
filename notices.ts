import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

const read = (file: string) => readFileSync(file, "utf8").trim();

function credits(group: string) {
  const index: Record<string, string[]> = JSON.parse(
    read(`notices/${group}.json`),
  );
  return Object.entries(index).map(([title, files]) => {
    const text = files
      .map((file) => read(`notices/${group}/${file}`))
      .join("\n\n");
    if (!text) throw new Error(`Missing notice for ${title}`);
    return { title, text };
  });
}

function packageNotices() {
  return read("notices/packages.txt")
    .split(/^=== /m)
    .slice(1)
    .map((block) => {
      const [title, ...body] = block.split("\n");
      const text = body.join("\n").trim();
      if (!title || !text) throw new Error(`Invalid notice for ${title}`);
      return { title, text };
    });
}

function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function render(packages = packageNotices()) {
  const groups = [
    {
      id: "app",
      name: "Plan Visualizer",
      items: [{ title: "MIT license", text: read("LICENSE") }],
    },
    { id: "fonts", name: "Fonts", items: credits("fonts") },
    { id: "wasm", name: "WebAssembly", items: credits("wasm") },
    { id: "elk", name: "Legacy graph layout", items: credits("elk") },
    {
      id: "packages",
      name: "Packages and service worker",
      items: packages,
    },
  ];
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Third-party notices · Plan Visualizer</title>
<style>
  :root { color-scheme: light dark; font: 100%/1.55 system-ui, sans-serif; }
  body { max-width: 52rem; margin: auto; padding: 1rem 1.25rem 4rem; overflow-wrap: anywhere; }
  h1, h2, h3 { line-height: 1.3; margin: 1.6em 0 .6em; }
  h3 { font-size: 1rem; }
  nav { display: flex; gap: .5rem 1rem; flex-wrap: wrap; }
  pre { white-space: pre-wrap; font: .875rem/1.6 ui-monospace, monospace; }
  section { border-top: 1px solid GrayText; margin-top: 2rem; }
</style>
<main>
<h1 id="top">Third-party notices</h1>
<p>Plan Visualizer includes open-source software and fonts. These credits also cover
older files kept available for open tabs. Use your browser’s Find command to locate a package.</p>
<nav aria-label="Notice sections">${groups
    .map(({ id, name }) => `<a href="#${id}">${name}</a>`)
    .join("\n")}</nav>
${groups
  .map(
    ({ id, name, items }) => `<section>
<h2 id="${id}">${name}</h2>
${items.map(({ title, text }) => `<h3>${escape(title)}</h3>\n<pre>${escape(text)}</pre>`).join("\n")}
<a href="#top">Back to top</a>
</section>`,
  )
  .join("\n")}
</main>
</html>`;
}

// Keep the document out of the JS bundle. Workbox precaches the generated
// HTML before its navigation fallback; no separate app route is needed.
export function notices(): Plugin {
  const inventory = "host-licenses.json";
  return {
    name: "visualizer-notices",
    config: () => ({ build: { license: { fileName: inventory } } }),
    configureServer(server) {
      server.middlewares.use(
        `${server.config.base}notices.html`,
        (_req, res) => {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(render());
        },
      );
    },
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const input = bundle[inventory];
        if (input?.type !== "asset")
          this.error("Missing Vite license inventory");
        const packages = packageNotices();
        // The review package has the same MIT text. Replace the credit so
        // the inventory check also rejects a mixed renderer/parser build.
        if (this.environment.config.define?.__CUSTOM_PLANS_ENABLED__ === true) {
          const renderer = packages.find(
            (item) => item.title === "plan-viz@0.1.35",
          );
          if (!renderer) this.error("Missing plan-viz license");
          renderer.title = "plan-viz@0.1.36-parser.0";
        }
        for (const { name, version, text } of JSON.parse(
          String(input.source),
        )) {
          const key = `${name}@${version}`;
          const normalized = text
            ?.replace(/\r\n/g, "\n")
            .replace(/[ \t]+$/gm, "")
            .trim();
          if (
            !packages.some(
              (entry) =>
                entry.title.split(", ").includes(key) &&
                (!normalized || entry.text === normalized),
            )
          ) {
            this.error(`Review notices/packages.txt for ${key}`);
          }
        }
        delete bundle[inventory];
        this.emitFile({
          type: "asset",
          fileName: "notices.html",
          source: render(packages),
        });
      },
    },
  };
}
