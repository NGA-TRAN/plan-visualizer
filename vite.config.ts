import { defineConfig, type ConfigEnv, type Plugin } from 'vite'
import { createReadStream } from 'node:fs'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'
import { dataFusionVersion, runtime } from './tools/query-archive'
import { loadQueryAssets } from './tools/query-preview'
import { notices } from './notices'

// Base path for GitHub Pages (repository name)
const base = process.env.GITHUB_PAGES === 'true' ? '/plan-visualizer/' : '/'

// Give the browser the actual chunk URL so an explicit retry can use a
// fresh module URL without duplicating the panel or reloading the editor.
function panelUrl(tool: string, source: string, flag: string): Plugin {
  const id = `virtual:${tool}-panel-url`
  let mode: 'serve' | 'build' | undefined
  return {
    name: `${tool}-panel-url`,
    configResolved(config) {
      if (config.define?.[flag] === true) mode = config.command
    },
    resolveId(name) {
      if (name === id) return '\0' + id
    },
    load(name) {
      if (name !== '\0' + id) return
      if (!mode) return 'export default ""'
      if (mode === 'serve') return `export default ${JSON.stringify(base + source)}`
      const ref = this.emitFile({
        type: 'chunk',
        id: path.resolve(__dirname, source),
        preserveSignature: 'strict',
      })
      return `export default import.meta.ROLLUP_FILE_URL_${ref}`
    },
  }
}

// Serve only the prebuilt runtime files. Never copy them into public/ or
// process them through Vite's module transforms, production build or PWA.
function localRuntime(route: string, directory: string, names: string[]): Plugin {
  const files = new Set(names)
  return {
    name: `local-${route}`,
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(base + route, (req, res) => {
        const name = req.url?.split('?')[0].slice(1) ?? ''
        if (!files.has(name)) {
          res.writeHead(404).end()
          return
        }
        const stream = createReadStream(path.join(__dirname, 'build', directory, name))
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader(
          'Content-Type',
          name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
        )
        stream.on('error', () => {
          if (res.headersSent) res.destroy()
          else res.writeHead(404).end()
        })
        stream.pipe(res)
      })
    },
  }
}

function queryEnabled({ command, mode }: ConfigEnv) {
  return command === 'serve' && mode === 'development' && process.env.LOCAL_QUERY_ENGINE === 'true'
}

function queryConfig(env: ConfigEnv, simulator: boolean) {
  const preview =
    env.command === 'build' && process.env.QUERY_ALPHA_PREVIEW === 'true'
      ? loadQueryAssets(process.env.QUERY_ARCHIVE, process.env.QUERY_SHA256)
      : undefined
  const plugin: Plugin | undefined = preview && {
    name: 'query-alpha-preview',
    buildStart() {
      for (const [name, source] of preview.files) {
        this.emitFile({ type: 'asset', fileName: preview.path + name, source })
      }
    },
  }
  return {
    define: {
      __LOCAL_QUERY_ENGINE__: queryEnabled(env) || !!preview,
      __QUERY_ENGINE_BASE__: JSON.stringify(base + (preview?.path ?? 'query-engine/')),
      __QUERY_DATAFUSION_VERSION__: JSON.stringify(dataFusionVersion),
    },
    plugin: queryEnabled(env)
      ? localRuntime('query-engine', simulator ? 'simulator/query-engine' : 'query-engine', runtime)
      : plugin,
  }
}

export default defineConfig((env) => {
  const simulator = queryEnabled(env) && process.env.LOCAL_SIMULATOR === 'true'
  const query = queryConfig(env, simulator)
  return {
    base,
    // Vite compiles fs.deny before configResolved. Preserve the Vite 7 defaults
    // when adding the private staging directory to non-Simulator dev servers.
    server: {
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/build/simulator-review/**', '**/build/full-plans-review/**', '**/build/custom-plans-review/**',
        ...(!simulator ? ['**/build/simulator/**'] : [])] },
    },
    define: { ...query.define, __SIMULATOR_ENABLED__: simulator, __FULL_PLANS_ENABLED__: false, __CUSTOM_PLANS_ENABLED__: false, __CUSTOM_PLANS_PREVIEW__: false, __CUSTOM_PLANS_REVISION__: '""', __FULL_PLANS_REVISION__: '""', __FULL_PLAN_CATALOG__: '[]' },
    plugins: [
      react(),
      notices(),
      panelUrl('query', 'src/features/query/QueryPanel.tsx', '__LOCAL_QUERY_ENGINE__'),
      panelUrl('simulator', 'src/features/simulator/SimulatorPanel.tsx', '__SIMULATOR_ENABLED__'),
      panelUrl('full-plans', 'src/features/simulator/FullPlansPanel.tsx', '__FULL_PLANS_ENABLED__'),
      panelUrl('custom-plans', 'src/features/simulator/CustomPlansPanel.tsx', '__CUSTOM_PLANS_ENABLED__'),
      query.plugin,
      simulator && localRuntime('datafusion', 'simulator', [
        'plan_sim_datafusion.js',
        'plan_sim_datafusion_bg.wasm',
      ]),
      simulator && {
        name: 'private-lessons',
        apply: 'serve',
        resolveId(id, importer) {
          if (id !== 'virtual:simulator-lessons') return
          // A retry must bypass the browser's failed import for both modules.
          const retry = importer?.match(/\?retry=\d+$/)?.[0] ?? ''
          return path.resolve(__dirname, 'build/simulator/lessons.js') + retry
        },
        configResolved(config) {
          if (!['127.0.0.1', 'localhost', '::1'].includes(String(config.server.host))) {
            throw new Error('Serve private lessons on loopback only.')
          }
        },
      },
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png'],
        manifest: {
          name: 'Plan Visualizer',
          short_name: 'PlanViz',
          description: 'Visualize DataFusion execution plans',
          theme_color: '#3b82f6',
          background_color: '#ffffff',
          display: 'standalone',
          start_url: base,
          orientation: 'any',
          icons: [
            {
              src: 'icons/icon-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any maskable',
            },
            {
              src: 'icons/icon-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
          ],
        },
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,wasm}'],
          globIgnores: ['**/node_modules/**/*', '**/query-engine/**', '**/QueryPanel-*.js', '**/simulator/**', '**/SimulatorPanel-*.js', '**/FullPlansPanel-*.js', '**/fullPlans-*.js', '**/CustomPlansPanel-*.js'],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          },
        },
      },
    },
  }
})
