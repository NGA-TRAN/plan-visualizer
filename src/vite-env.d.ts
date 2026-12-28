/// <reference types="vite/client" />

declare const __LOCAL_QUERY_ENGINE__: boolean;
declare const __QUERY_ENGINE_BASE__: string;
declare const __QUERY_DATAFUSION_VERSION__: string;

declare module "virtual:query-panel-url" {
  const url: string;
  export default url;
}
