import { useState } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { FullPlanLesson } from "virtual:full-plans";
import {
  exampleFromUrl,
  exampleRoute,
  resolveExample,
  resolveReference,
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
      className="min-w-0 space-y-3 text-sm text-gray-900 dark:text-gray-100"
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
      <div hidden={!target}>
        <FullPlanLesson
          id={lesson.id}
          layout={layout.id}
          theme={theme}
          active={active && !!target}
          navigationRequestId={requestId}
          onLayoutChange={(id) => {
            const next = resolveExample(lesson, id);
            if (active && next && id !== layout.id) {
              // Keep the originating query one history entry away. Replacing
              // the layout does not issue a new simulation request.
              navigate(exampleRoute("simulator", next), {
                replace: true,
                state: location.state,
              });
            }
          }}
          onOpenInQueryEngine={openQuery}
        />
      </div>
    </section>
  );
}
