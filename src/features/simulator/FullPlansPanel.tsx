import { useState } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { FullPlanLesson } from "virtual:full-plans";
import {
  exampleFromUrl,
  exampleRoute,
  resolveExample,
  resolveReference,
  type Layout,
  type QuerySampleReference,
} from "@/features/navigation/fullPlans";
import { useAppStore } from "@/store";
import { Button } from "@/shared/components";

export default function FullPlansPanel({ active }: { active: boolean }) {
  const theme = useAppStore((state) => state.theme.resolved);
  const location = useLocation();
  const navigate = useNavigate();
  const navigation = useNavigationType();
  const [invalidReference, setInvalidReference] = useState(false);
  const [selected, setSelected] = useState(() => {
    const first = __FULL_PLAN_CATALOG__[0];
    return resolveExample(first, first.defaultLayout)!;
  });
  const [layouts, setLayouts] = useState<Record<string, Layout>>({});
  const [requestId, setRequestId] = useState<string>();

  const params = new URLSearchParams(location.search);
  const explicit =
    active &&
    ["lesson", "layout", "sampleVersion"].some((key) => params.has(key));
  const target = explicit ? exampleFromUrl(params, "lesson") : selected;
  if (
    target &&
    (target.lesson.id !== selected.lesson.id ||
      target.layout.id !== selected.layout.id)
  ) {
    if (target.lesson.id !== selected.lesson.id) {
      setLayouts({ ...layouts, [selected.lesson.id]: selected.layout.id });
      setInvalidReference(false);
    }
    setSelected(target);
  }
  // A history traversal is not a fresh simulation request.
  const incoming = location.state?.navigationRequestId;
  if (
    explicit &&
    target &&
    navigation === "PUSH" &&
    typeof incoming === "string" &&
    incoming !== requestId
  ) {
    setRequestId(incoming);
  }

  const { lesson, layout } = selected;
  function selectPlan(id: string, layoutId?: Layout) {
    if (!active) return;
    const next = __FULL_PLAN_CATALOG__.find((item) => item.id === id);
    if (!next) return;
    const example = resolveExample(
      next,
      layoutId ?? layouts[id] ?? next.defaultLayout,
    );
    if (example && (next.id !== lesson.id || example.layout.id !== layout.id)) {
      // Picker changes are not fresh simulation requests. Keep Back to query
      // one history entry away, even after switching both lesson and layout.
      navigate(exampleRoute("simulator", example), {
        replace: true,
        state: location.state,
      });
    }
  }

  function openQuery(reference: QuerySampleReference) {
    if (!active) return;
    // In Compare the requested side need not be the primary layout.
    const example = resolveReference(lesson, reference);
    setInvalidReference(!example);
    if (example)
      navigate(exampleRoute("query", example), {
        state: { fromSimulator: true },
      });
  }

  return (
    <section
      data-lesson-revision={__FULL_PLANS_REVISION__}
      className="@container min-w-0 space-y-3 text-sm text-gray-900 dark:text-gray-100"
    >
      {!target && (
        <div role="alert">
          This lesson or layout is unavailable.{" "}
          <Button
            size="sm"
            onClick={() =>
              navigate("/?tool=simulator&view=plans", { replace: true })
            }
          >
            Show available lesson
          </Button>
        </div>
      )}
      {invalidReference && (
        <p role="alert">This example is not compatible with Query Engine.</p>
      )}
      {target && __FULL_PLAN_CATALOG__.length > 1 && (
        <label className="flex min-w-0 flex-col gap-1 font-medium @lg:flex-row @lg:items-center @lg:gap-3">
          <span className="shrink-0">Lesson</span>
          <select
            className="input min-w-0 max-w-full py-1.5 font-normal @lg:w-auto"
            value={lesson.id}
            onChange={(event) => selectPlan(event.target.value)}
          >
            {__FULL_PLAN_CATALOG__.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div hidden={!target}>
        <FullPlanLesson
          id={lesson.id}
          layout={layout.id}
          theme={theme}
          active={active && !!target}
          navigationRequestId={requestId}
          onLayoutChange={(id) => selectPlan(lesson.id, id)}
          onOpenInQueryEngine={openQuery}
        />
      </div>
    </section>
  );
}
