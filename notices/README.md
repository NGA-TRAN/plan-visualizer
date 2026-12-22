# Third-party notices

Open **Third-party notices** in the sidebar. The link opens `notices.html`
in another tab, so it does not replace an unsaved diagram. The document is
part of the offline app and requires no scripts or external fonts.

## Sources

- [Plan Visualizer](../LICENSE) and [packages](packages.txt) have separate
  terms. The MIT text for `plan-viz` is reproduced as distributed.
- [Fonts](fonts), [WebAssembly](wasm) and the [ELK graph layout](elk)
  include material not listed separately by the JavaScript bundler.
- Browser code is bundled and minified. The current Workbox service worker
  includes a loader generated from the `loader.ejs` template. Previous
  deployments contribute only files under `assets/`, not their workers.

### Scope of supplemental notices

The retained [elkjs worker](https://github.com/kieler/elkjs/blob/a8304cf79fde75bc2ab1a89d28320f53f8637436/lib/elk-worker.js)
references EMF Common and Ecore, Xbase, Guava and GWT. The source JARs
linked in [the ELK notices](elk) use the versions declared by the
[published build](https://github.com/kieler/elkjs/blob/a8304cf79fde75bc2ab1a89d28320f53f8637436/build.gradle).
The [EMF parent](https://repo.maven.apache.org/maven2/com/genmymodel/emf/gwt/emf-parent/2.12.4/emf-parent-2.12.4.pom)
and Java headers specify [EPL-1.0](https://github.com/spdx/license-list-data/blob/8ef412df51e71cd92dafdf837676973375627222/text/EPL-1.0.txt),
separate from the EPL-2.0 terms for ELK and Xbase. These are source
references, not proof of an exact reconstruction of the published worker.

For fonts, distinguish the four local Assistant files from the editor's
remote font references and from fonts embedded in an exported document.
The [OFL FAQ](https://openfontlicense.org/ofl-faq/) covers document embedding
in §§1.11–1.13 and webfont distribution in §§2.6 and 2.10. Check the
[editor’s export fallback](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/fonts/ExcalidrawFontFace.ts#L58-L99)
before treating a remote URL, a reusable font and an embedded subset alike.
Do not apply the OFL to a font whose terms have not been established.

## Updating the inventory

The initial inventory combines the Vite package entries from the
[current lock](https://github.com/NGA-TRAN/plan-visualizer/blob/3315428/package-lock.json)
and [older lock](https://github.com/NGA-TRAN/plan-visualizer/blob/4f34acd/package-lock.json).
Retain credits for files needed by open tabs, even if a fresh build no
longer uses them. Review both previous successful deployments before removing
entries. Do not derive the inventory from the npm dependency list alone.

1. Build using the locked dependencies. In `packages.txt`, start each block
   with `=== ` followed by one or more comma-separated `name@version` labels,
   a blank line and the original notice. Group identical texts only. Include
   additional required texts as separate blocks. The [Vite plugin](../notices.ts)
   checks package versions and supplied license text before emitting the page.
2. For missing texts, check the matching source release and distribution,
   not just the SPDX field. For non-package material add the text file to
   its directory and reference it in the corresponding JSON index. Inspect
   embedded libraries, fonts, exports and generated or fetched code separately.
3. Check the final combined site **after** copying previous assets. Review
   changed locks or binary inputs before updating [the checks](../tools/verify-host-notices.mjs).
   They recognize standalone fonts, WASM, literal base64 WASM and the retained
   ELK chunk. They cannot identify all bundled code, establish source
   correspondence or check the licensing of user exports.

```sh
export GITHUB_PAGES=true
npm run build
npm run test:e2e -- tests/notices.spec.ts
node tools/verify-host-notices.mjs dist
```

The deployment workflow also passes the two previous checkout directories to
the last command, after copying their assets. Rebuild each checkout from its
own source; never reuse a previous merged Pages upload as a retention input.

### Supplemental package sources

- [Radix](https://github.com/radix-ui/primitives/blob/21a7c97dc8efa79fecca36428eec49f187294085/LICENSE),
  [micromark](https://github.com/micromark/micromark/blob/94b7679646bc0221899bba034f52f4abb3700f81/license),
  [Excalidraw](https://github.com/excalidraw/excalidraw/blob/v0.18.1/LICENSE),
  and the license section of the `fastdom@1.0.12` npm README.
- [Protobuf](https://github.com/bufbuild/protobuf-es/blob/01a8c3b7c95d17758c641b2b9e8ee2f14a3ee9d7/LICENSE)
  plus the Google BSD header in `dist/esm/wire/varint.js`.
- [Dagre D3](https://github.com/dagrejs/dagre-d3/blob/05e5bba83f7b0c23f35d812057eb4ecd4bb4048e/LICENSE)
  and the [fork notice](https://github.com/tbo47/dagre-es/blob/b0611bac4702f54d1bdcc897172bf6a962345ef4/LICENSE.md);
  [scroll-bar 2.3.8 permission](https://github.com/theKashey/react-remove-scroll-bar/issues/98#issuecomment-7572704424)
  to use the 2.3.9 MIT file.
- [Feather](https://github.com/feathericons/feather/blob/a299aad93bffe2b85ad49d49aa04aff735d52a65/LICENSE)
  in addition to Lucide, the Zlib header in `pako/lib/zlib/inflate.js`,
  and the distribution header of `dompurify/dist/purify.es.mjs`.
