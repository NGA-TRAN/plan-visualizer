# Contributing to Plan Visualizer

Thank you for your interest in contributing to Plan Visualizer! This document provides guidelines and instructions for contributing to the project.

## Getting Started

### Fork the Repository

To contribute to this project, you'll need to fork the repository first:

1. Navigate to the [Plan Visualizer repository](https://github.com/NGA-TRAN/plan-visualizer)
2. Click the "Fork" button in the top-right corner
3. This creates a copy of the repository in your GitHub account

### Clone Your Fork

After forking, clone your fork to your local machine:

```bash
git clone https://github.com/YOUR_USERNAME/plan-visualizer.git
cd plan-visualizer
```

### Set Up Upstream Remote

Add the original repository as an upstream remote to keep your fork synchronized:

```bash
git remote add upstream https://github.com/NGA-TRAN/plan-visualizer.git
```

## Development Setup

### Prerequisites

- **Node.js**: Version 24 LTS (pinned in .nvmrc and package.json for nvm and Volta)
- **npm**: Comes with Node.js, or install separately
- **Git**: For version control

### Installation

1. Install dependencies:

```bash
nvm install
nvm use
npm ci
```

Volta users automatically use the version pinned in package.json and can run npm ci directly. CI reads the same version from .nvmrc.

2. Verify the installation:

```bash
npm list plan-viz @excalidraw/excalidraw
```

You should see the required packages listed.

## Development Workflow

### Running the Development Server

Start the development server with hot-reload:

```bash
npm run dev
```

The application will be available at `http://localhost:5173/` (or the next available port shown by Vite).

### Preview the Pages build with Query Engine and Plan Simulator

`npm run dev` and `npm run build` default to Visualizer only. To test all
three tools with the same pinned releases as Pages, unset the local preview
flags, run `npm ci`, then:

```sh
GITHUB_PAGES=true npm run build:pages
GITHUB_PAGES=true node tools/query-release.ts test
GITHUB_PAGES=true node node_modules/vite/bin/vite.js preview --host 127.0.0.1
```

The build downloads the Query Engine npm archive, plus the five Basic Operators
assets, the Plan Lessons archive and checksum, and the six Query Plans files from
[plan-simulator releases](https://github.com/NGA-TRAN/plan-simulator/releases)
without credentials. No Simulator npm package or sibling checkout is needed.
In **Plan Simulator (Alpha)**, try **Next event** on Scan, then choose Hash Join.
Switch tools and return to check that the lesson stays paused at your position.
In **Query Plans**, use **Explain** → **Simulate plan** from Query Engine
to step through a submitted plan without executing the query.
In **Plan Lessons**, compare layouts and open a plan tree on each side.
Try **Open in Query Engine** from each layout and **Back to Simulator**.
See [release checks](tools/QUERY_RELEASE.md) for digest and rollback rules.

### Optional local Query Engine (Alpha)

For engine development, `npm run build` in
[Plan Query Engine](https://github.com/NGA-TRAN/plan-query-engine) creates
a private preview archive. Use it with its independently verified SHA-256.
This is a separate path from the published package. Do not add a
`file:` dependency or commit the tarball. After `npm ci`:

```bash
npm run stage:query -- /absolute/path/to/plan-query-engine-VERSION.tgz REPLACE_WITH_VERIFIED_DIGEST
GITHUB_PAGES=true LOCAL_QUERY_ENGINE=true npm run dev -- --host 127.0.0.1 --port 5190 --strictPort
```

Open `http://127.0.0.1:5190/plan-visualizer/`, select **Query Engine (Alpha)**
and run the Tiny shop join. Use **Explain Analyze** → **Visualize plan** to
see metrics. Redraw changes the diagram without executing the query again.
**Back to query** restores the draft and output in this session. Refresh
does not restore or run SQL. Cancel terminates the active worker.

For Bike share, compare the two **Peak hour counts** samples. Both use four
sorted station ranges and four target partitions. Only the join sample opens
**DataFusion optimizer** with `hash_join_single_partition_threshold = 0`.
Compare **Explain** before and after switching **Data layout** to
**2 mixed-station partitions**. The SQL and optimizer settings stay the same;
the input distribution and ordering change. Check that the previous result
and diagram retain the submitted settings until you run the query again.

`GITHUB_PAGES=true LOCAL_QUERY_ENGINE=true npm run test:e2e` runs the
integration tests on port 4177. Omit `GITHUB_PAGES` to test the root base.
Do not run both suites together. Staging checks the declaration contract
and writes only to ignored `build/query-engine/`. Never put the archive or
its contents in `public/`. Restart without `LOCAL_QUERY_ENGINE` to disable.

### Local review of a release-format Query Engine candidate

For a release-format tarball, use the version and three SHA-256 values from
the engine review handoff. Leave all private preview variables unset.
This builds an isolated site under ignored `build/query-review/`, without
changing `dist/`, the approved Pages pin or npm dependencies.

```sh
node tools/review-query.ts build "$ARCHIVE" "$VERSION" "$SHA256" "$LICENSE_SHA256" "$NOTICE_SHA256"
node tools/review-query.ts test "$ARCHIVE" "$VERSION" "$SHA256" "$LICENSE_SHA256" "$NOTICE_SHA256"
GITHUB_PAGES=true node node_modules/vite/bin/vite.js preview --outDir build/query-review/site --host 127.0.0.1 --port 5206 --strictPort
```

The optimizer tests compare the catalog to effective DataFusion settings,
exercise invalid inputs and check Tiny shop join plans for all three actions.
Run the pinned suite separately to compare with the current Pages release.

### Local production preview with Tiny shop and Bike share

Use the same private npm tarball and SHA-256. No dev staging is needed.
The preview accepts only the two v1 datasets. The runtime is served from the site
under a versioned URL, never from an external service. The browser downloads
the catalog on opening Query Engine and loads DataFusion on the first query
action. Visualizer-only visits do not load or precache either.

Both builds use the locked `plan-viz` 0.1.36. The alpha preview tests also
verify the exported arrows on both four-partition examples using the
[in-memory scan fix](https://github.com/NGA-TRAN/plan_viz/pull/104).

Run the following in a subshell to keep the flags local. **Do not publish this
build.** The engine has an Apache-2.0 license and third-party notices;
this private package is not an approved release. See [release checks](tools/QUERY_RELEASE.md).

```sh
(
  export GITHUB_PAGES=true
  npm run build -- --outDir build/visualizer-only
  export QUERY_ALPHA_PREVIEW=true
  export QUERY_ARCHIVE=/absolute/path/to/plan-query-engine-VERSION.tgz
  export QUERY_SHA256=REPLACE_WITH_VERIFIED_DIGEST
  node --test tests/query-preview.test.ts
  npm run build
  npm run test:e2e
  node tools/test-query-upgrade.mjs build/visualizer-only dist
  node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5192 --strictPort
)
```

Open `http://127.0.0.1:5192/plan-visualizer/`. Check the existing Visualizer,
then use the sidebar to run a query, inspect the plan and return to the editor.
To remove the optional files, stop the preview and rebuild with `npm run build`
outside the subshell. The development flag `LOCAL_QUERY_ENGINE` alone never
enables this production preview.

The upgrade check uses installed Chrome and a temporary loopback server.
To rehearse a release, substitute a Visualizer-only Pages build with the
[offline update fix](https://github.com/NGA-TRAN/plan-visualizer/pull/39)
for `build/visualizer-only`. It verifies that the current tab keeps its
shared diagram or SQL draft and results through activation, while a second
tab opens the updated app offline. Missing optional files must not trigger
a Visualizer refresh.

### Building for Production

Build the project for production:

```bash
npm run build
```

This command:

- Runs TypeScript type checking (`tsc`)
- Builds the production bundle with Vite (`vite build`)
- Outputs optimized files to the `dist/` directory

### Testing the Production Build Locally

Build and preview the production app locally:

```bash
npm run preview
```

This command:

- Runs TypeScript type checking (`tsc`)
- Builds the production bundle (`vite build`)
- Starts a preview server (`vite preview`)

The preview will be available at **http://localhost:4173/** (or the next available port shown by Vite).

> **Note**: The preview server serves the production build, which is useful for testing how the app will behave when deployed.

### Other Useful Commands

- **Type checking**: `npm run type-check` - Check TypeScript types without building
- **Linting**: `npm run lint` - Check code for linting errors
- **Formatting**: `npm run format` - Format code with Prettier

### Automated browser checks

Install the test browser once, then build and run the regression suite:

```bash
npx playwright install chromium
npm run build
npm run test:e2e
```

To use an existing Google Chrome installation locally, run
`PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`. The tests start an isolated
preview on port 4177 and cover all sample plans, range-partitioned source
summaries, file/text inputs, theme styles, exports, and the first visualization
after an offline reload. Sharing checks cover clipboard copying and fallback,
exact text round-trips, automatic diagrams on desktop/mobile, damaged or
oversized links, and edits during loading.
`tests/deployment.spec.ts` switches asset paths on one origin during an
upgrade and rollback. It tests the first visualization in a still-open tab
offline, a new visitor, reopening after the update, and recovery from missing
modules with and without available session storage.
Metrics checks cover both synthetic samples in all three display modes, all
palettes, metric selection, exported scenes, view sharing, missing measurements,
saved interpretation settings, zero versus missing values, comparison-group
names, sharing and resets, and stale asynchronous conversions.
Interpretation checks exercise automatic defaults for pasted, uploaded and shared
distributed metric maps, legacy-link compatibility, mobile layouts,
and absent or invalid measurements that must remain uncolored.

For deployment-path verification:

```bash
GITHUB_PAGES=true npm run build
GITHUB_PAGES=true npm run test:e2e
```

`test:e2e` uses the existing `dist/` build; it does not rebuild the app. Keep
`GITHUB_PAGES` the same for the build and tests. Playwright checks the preview's
asset paths before starting tests and reports a mismatched build immediately.
Run these suites sequentially, and do not rebuild the app during a test run:
both modes share `dist/`, port 4177, and `test-results/`.

### Sharing

Share links always target the public app, including when copied from localhost.
To test a local change, replace `https://nga-tran.github.io/plan-visualizer/` in
the copied link with your local app URL, keeping the entire `#plan=…` fragment.
Opening the link restores the text, display mode, metric, palette, interpretation
assumptions, and any selected comparison group or physical variant, then renders
the diagram automatically.
Definitions applied during visualization are also shared. Older v2 links restore
their saved automatic/manual preference for the initial drawing; clicking
Visualize or loading a new input uses automatic interpretation. Older v2 links
without a preference use automatic interpretation, and v1 text-only links still
open in Normal mode. The UI does not expose producer-profile dropdowns.

New links use `#plan=v2.`: gzip-compressed UTF-8 JSON containing `plan` and
`settings`, encoded as URL-safe base64. Legacy `#plan=v1.` compressed text links
remain supported and open in Normal mode. Links include the current input and
selected settings; manual diagram edits require scene export.
The limits are 1 MiB of decoded payload and 32,000 URL characters; file uploads allow
up to 5 MiB. Clipboard failures show a link for manual copying.

### Deployment

Pull requests targeting `master` run lint, TypeScript checks, a GitHub Pages
build, and browser tests. After merge, the workflow repeats those checks and
automatically publishes to [GitHub Pages](https://nga-tran.github.io/plan-visualizer/).
Check that the deployment job succeeds before treating a change as live.
The workflow is defined in [.github/workflows/deploy.yml](.github/workflows/deploy.yml).

The [service worker](src/sw.ts) activates after the new build finishes
precaching. New tabs use that build; existing editors are never reloaded.
Keep retired hashed assets available for lazy imports by those tabs, even
offline. A later activation removes them once their original tabs close.
Only app routes should fall back to `index.html`; standalone documents
such as `notices.html` must not enter React Router.

For browsers without a working offline cache, Pages
also retains two previous builds' hashed `assets/`. CI rebuilds the last
two successful `master` deployments with their original package pins and copies only
missing assets **after** the current precache manifest is generated. Old
HTML and service workers are never copied. See [release checks](tools/QUERY_RELEASE.md)
for the engine archive and rollback requirements.

If an import still fails, **Refresh now** saves the current plan and view
settings in this tab's session storage for one reload. The editor removes
the temporary copy on startup. A storage failure cancels the refresh.
Manual drawing edits are not saved; export them first. No automatic reload
is performed.

### Browser data and bundle maintenance

Refresh the compatibility databases periodically with
`npm update baseline-browser-mapping caniuse-lite`, review the lockfile, and
rerun the checks above.

The browser suite limits foreground JavaScript loading before visualization
to 600 KB (uncompressed). The editor and its CSS load when the first plan is
visualized. Offline precaching intentionally still downloads the complete
app in the background, including the editor and export support.

Vite's default 500 KB chunk warnings remain enabled. Excalidraw's bundled
editor, Mermaid/ELK layout code, and font-subsetting code still exceed that
threshold. Review these separately when updating Excalidraw; splitting our
application cannot safely subdivide those prebuilt library modules. Check
startup transfer, rendering, image/scene exports, and offline behavior
before changing caching or chunk boundaries.

## Making Changes

### Create a Branch

Create a new branch for your changes:

```bash
git checkout -b feature/your-feature-name
```

Or for bug fixes:

```bash
git checkout -b fix/your-bug-description
```

### Make Your Changes

- Write clean, readable code
- Follow the existing code style
- Add comments where necessary
- Update documentation if needed

### Test Your Changes

Before submitting:

1. **Run the development server** and test your changes:

   ```bash
   npm run dev
   ```

2. **Build and preview** to ensure the production build works:

   ```bash
   npm run preview
   ```

   Then open the URL printed by Vite (normally http://localhost:4173/).

3. **Run type checking**:

   ```bash
   npm run type-check
   ```

4. **Run linting**:

   ```bash
   npm run lint
   ```

5. **Run browser tests** using the build and commands under Automated browser checks.

### Commit Your Changes

Write clear, descriptive commit messages:

```bash
git add .
git commit -m "feat: describe the new behavior"
```

Use conventional commit prefixes when appropriate:

- `feat:` for features
- `fix:` for bug fixes
- `chore:` for maintenance
- `refactor:` for code refactoring
- `docs:` for documentation changes

### Keep Your Fork Updated

Before creating a pull request, sync your fork with the upstream repository:

```bash
git fetch upstream
git checkout master
git merge upstream/master
git push origin master
```

Then update your feature branch:

```bash
git checkout feature/your-feature-name
git merge master
```

## Submitting Changes

### Push to Your Fork

Push your branch to your fork:

```bash
git push origin feature/your-feature-name
```

### Create a Pull Request

1. Go to your fork on GitHub
2. Click "New Pull Request"
3. Select your branch and target `NGA-TRAN/plan-visualizer:master`
4. Fill out the pull request template (if available) with:
   - Description of changes
   - Related issues (if any)
   - Testing steps
   - Screenshots (if applicable)

### Pull Request Guidelines

- Keep pull requests focused on a single feature or fix
- Write clear descriptions of what changed and why
- Reference related issues
- Ensure all checks pass (linting, type checking, etc.)
- Be responsive to feedback and questions

## Code Style

- Follow TypeScript best practices
- Use functional components with hooks
- Follow the existing project structure
- Use meaningful variable and function names
- Add JSDoc comments for complex functions

## Project Structure

```
plan-visualizer/
├── src/
│   ├── app/              # App configuration and routing
│   ├── features/         # Feature modules
│   ├── shared/           # Shared components and utilities
│   ├── store/            # State management
│   └── types/            # TypeScript type definitions
├── public/               # Static assets
├── tests/                # Playwright browser regression tests
├── dist/                 # Generated production build output
└── specs/                # Historical design and planning documents
```

## Questions?

If you have questions or need help:

- Open an issue on GitHub
- Check existing issues and discussions
- Review the [README.md](README.md) for project overview

## License

By contributing, you agree that your contributions will be licensed under the MIT License.

Thank you for contributing to Plan Visualizer! 🎉
