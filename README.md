# Plan Visualizer

Visualize Apache DataFusion physical execution plans as interactive, color-coded diagrams, powered by [plan-viz](https://github.com/NGA-TRAN/plan_viz) and Excalidraw.

**[Open the app](https://nga-tran.github.io/plan-visualizer/)**

- Paste a plan, upload or drop a text file, or choose a single-node, custom, distributed, metrics, or encoded (beta) sample. Encoded plans are compressed `datafusion-distributed` plan dumps.
- Choose **Normal**, **Labels**, or **Labels + heatmap**, then click **Visualize**. Metric views let you select a metric; heatmaps offer Orange, Blue, Purple, and Spectrum palettes. Every palette uses white for measured zero; Spectrum adds six positive-color anchors while retaining linear scaling. Normal is the default.
- Edit diagrams and export PNG, SVG, or Excalidraw JSON.
- Tall diagrams automatically get more room after **Visualize**. Use **Edit input** to bring back the full editor or **Hide input** to focus on the diagram. Drag the divider or focus it and use the arrow keys. Your browser remembers a manual split until you click **Auto size** or double-click the divider.
- **Expand workspace** next to the theme toggle hides the sidebar and header. Press **Esc** or click **Restore workspace** to return.
- Click **Share** to copy a link that restores the plan text and selected display settings, then automatically opens its diagram. Older links still open in Normal mode.
- Use light/dark themes, desktop/mobile layouts, and offline access after the app is cached.

**[Query Engine (Alpha)](docs/query-engine-alpha.md)** is optional. Use the
sidebar to run SQL against Tiny shop, Medium shop or Bike share. After **Run**,
**Explain** or **Explain Analyze**, choose **Visualize plan** for a diagram
or **Simulate plan** to follow the rows. SQL runs in the browser using
[Plan Query Engine](https://github.com/NGA-TRAN/plan-query-engine).
Start online for the first query. Opening the Visualizer alone does not
download the engine.

**[Plan Simulator (Alpha)](https://nga-tran.github.io/plan-visualizer/?tool=simulator)**
offers three ways to explore execution with [plan-simulator](https://github.com/NGA-TRAN/plan-simulator):

- **Basic Operators** — step through 12 examples. Try **Fetch** in Sort to explore TopK, or combine **Skip** and **Fetch** in SortPreservingMergeExec to see how ordered OFFSET works.
- **[Query Plans](docs/query-engine-alpha.md#simulate-your-own-query-plan)** — simulate a supported physical plan from Query Engine, including edited SQL. **Explain** is enough. Playback uses the original submission and data without running SQL again.
- **[Plan Lessons](https://nga-tran.github.io/plan-visualizer/?tool=simulator&view=plans)** — compare two data layouts in either Bike share **Peak hour counts** lesson. Inspect operators in **Plan tree** or use **Open in Query Engine** for an editable example without replacing your draft.

Start online to load each mode on demand. Switching tools pauses playback
and keeps your position. Execution timing is illustrative. See the
[release notes](docs/query-plans-release.md) for sample coverage and limitations.

Share links contain compressed plan text and display settings and need no backend or account. Manual diagram edits are saved through JSON export. Very large plans must be shared as text files.

Metric interpretation is automatic: paste or upload a plan, choose **Labels** or **Labels + heatmap**, and click **Visualize**. The app applies supported DataFusion metric definitions and distributed task interpretation when they enable numeric comparison. These are assumptions about the supported format, not verified producer metadata; unfamiliar producers may use different units or task keys. Values that cannot be compared remain reported labels without a heatmap. Missing values display **Not reported**; measured zero remains distinct. Display changes apply on **Visualize**, which regenerates the diagram. The two metrics samples are synthetic teaching examples. Encoded plans may store metric values approximately, within the dump's relative accuracy; the diagram does not mark which values are approximate.

## Run locally

Use Node.js 24 (the exact version is pinned in [.nvmrc](.nvmrc)).

```bash
npm ci
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173/`).

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks, sharing limits, and deployment. Merges to `master` deploy automatically to GitHub Pages after CI passes.

[MIT license](LICENSE) · [Third-party notices](notices/README.md) · [Report an issue](https://github.com/NGA-TRAN/plan-visualizer/issues)
