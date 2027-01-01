import type {
  DatasetLearning,
  QueryRun,
  ResolvedSimulationInputs,
} from "../query/queryApi";

// The completion belongs to its issuing engine. Neither it nor the resolved
// snapshot may go in router state, persisted stores or shared plan URLs.
export type CustomPlanRequestV1 = Readonly<{
  version: 1;
  origin: "query-engine";
  completed: QueryRun;
  resolved: ResolvedSimulationInputs;
  /** Optional teaching context, not a claim about the submitted plan. */
  learning?: DatasetLearning;
}>;

export type CustomPlanSession = Readonly<{
  request: CustomPlanRequestV1;
  navigationRequestId: string;
}>;

export type OpenCustomPlan = (request: CustomPlanRequestV1) => void;

// Only Simulator inspects parser output and decides which plans are supported.
export type CustomPlanSimulationProps = CustomPlanSession & {
  readonly active: boolean;
  readonly onNewPlan?: () => void;
  readonly theme: "light" | "dark";
  readonly parsePhysicalPlanStrict: typeof import("plan-viz/parser").parsePhysicalPlanStrict;
};
