/// <reference types="vite/client" />

declare const __LOCAL_QUERY_ENGINE__: boolean;
declare const __SIMULATOR_ENABLED__: boolean;
declare const __FULL_PLANS_ENABLED__: boolean;
declare const __CUSTOM_PLANS_ENABLED__: boolean;
declare const __CUSTOM_PLANS_PREVIEW__: boolean;
declare const __CUSTOM_PLANS_REVISION__: string;
declare const __FULL_PLANS_REVISION__: string;
declare const __FULL_PLAN_CATALOG__: readonly import("./features/navigation/fullPlans").Lesson[];
declare const __SIMULATOR_NOTICES__: string;
declare const __QUERY_ENGINE_BASE__: string;
declare const __QUERY_DATAFUSION_VERSION__: string;

declare module "virtual:query-panel-url" {
  const url: string;
  export default url;
}

declare module "virtual:simulator-panel-url" {
  const url: string;
  export default url;
}

declare module "virtual:full-plans-panel-url" {
  const url: string;
  export default url;
}

declare module "virtual:custom-plans-panel-url" {
  const url: string;
  export default url;
}

declare module "virtual:custom-plans" {
  export const CustomPlanSimulation: import("react").ComponentType<
    import("./features/simulator/customPlans").CustomPlanSimulationProps
  >;
}

// The public renderer does not ship the experimental parser entry yet.
declare module "plan-viz/parser" {
  export function parsePhysicalPlanStrict(
    text: string,
  ): { originalText: string } & (
    | { ok: true; root: { operator: string } }
    | { ok: false; diagnostics: readonly { message: string }[] }
  );
}

declare module "virtual:full-plans" {
  export const FullPlanLesson: import("react").ComponentType<
    import("./features/navigation/fullPlans").FullPlanLessonProps
  >;
}

declare module "virtual:simulator-lessons" {
  export const revision: string;
  export const LESSONS: readonly {
    id: string;
    category: string;
    label: string;
  }[];
  export const OperatorLesson: import("react").ComponentType<{
    id: string;
    theme: "light" | "dark";
    active: boolean;
  }>;
}
