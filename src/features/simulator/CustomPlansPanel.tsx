import { parsePhysicalPlanStrict } from "plan-viz/parser";
import { useNavigate } from "react-router-dom";
import { CustomPlanSimulation } from "virtual:custom-plans";
import { QUERY_ROUTE } from "@/features/navigation/toolRoutes";
import { useAppStore } from "@/store";
import type { CustomPlanSession } from "./customPlans";

export default function CustomPlansPanel({
  active,
  customPlan,
}: {
  active: boolean;
  customPlan: CustomPlanSession;
}) {
  const theme = useAppStore((state) => state.theme.resolved);
  const navigate = useNavigate();
  return (
    <section
      data-simulator-revision={__CUSTOM_PLANS_REVISION__}
      className="min-w-0 text-gray-900 dark:text-gray-100"
    >
      <CustomPlanSimulation
        {...customPlan}
        parsePhysicalPlanStrict={parsePhysicalPlanStrict}
        active={active}
        onNewPlan={() => navigate(QUERY_ROUTE)}
        theme={theme}
      />
    </section>
  );
}
