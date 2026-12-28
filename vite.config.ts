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
function queryPanelUrl(): Plugin {
  const id = 'virtual:query-panel-url'
  const source = 'src/features/query/QueryPanel.tsx'
  let mode: 'serve' | 'build' | undefined
  return {
    name: 'query-panel-url',
    configResolved(config) {
      if (config.define?.__LOCAL_QUERY_ENGINE__ === true) mode = config.command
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
function localEngine(): Plugin {
  const files = new Set(runtime)
  return {
    name: 'local-query-engine',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(`${base}query-engine`, (req, res) => {
        const name = req.url?.split('?')[0].slice(1) ?? ''
        if (!files.has(name)) {
          res.writeHead(404).end()
          return
        }
        const stream = createReadStream(path.join(__dirname, 'build/query-engine', name))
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

function queryConfig(env: ConfigEnv) {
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
    plugin: queryEnabled(env) ? localEngine() : plugin,
  }
}

export default defineConfig((env) => {
  const query = queryConfig(env)
  return {
    base,
    define: query.define,
    plugins: [
      react(),
      notices(),
      queryPanelUrl(),
      query.plugin,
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
          globIgnores: ['**/node_modules/**/*', '**/query-engine/**', '**/QueryPanel-*.js'],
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
