// Host side of Full Plans v1. Only metadata from a reviewed manifest belongs
// here. Neither panel imports the other, or a second copy of its runtime.
export type Layout = "original" | "ranges";
export type Lesson = {
  id: string;
  sampleVersion: number;
  label: string;
  dataset: { id: string; version: string };
  rideCount: number;
  presetId: string;
  defaultLayout: Layout;
  sql: { text: string };
  settingsProfile: {
    id: string;
    targetPartitions: number;
    batchSize: number;
    previewRows: number;
    optimizer: Record<string, number | boolean>;
  };
  layouts: readonly { id: Layout; rangeLayout: boolean; label: string }[];
};

export type QuerySampleReference = Readonly<{
  version: 1;
  lessonId: string;
  sampleVersion: number;
  datasetId: string;
  datasetVersion: string;
  presetId: string;
  settingsProfileId: string;
  layout: Layout;
}>;

export type FullPlanLessonProps = {
  id: string;
  layout: Layout;
  onLayoutChange: (layout: Layout) => void;
  theme: "light" | "dark";
  active: boolean;
  navigationRequestId?: string;
  onOpenInQueryEngine?: (reference: QuerySampleReference) => void;
};

export type Example = { lesson: Lesson; layout: Lesson["layouts"][number] };

export function resolveExample(lesson: Lesson, layoutId: string | null) {
  const layout = lesson.layouts.find((item) => item.id === layoutId);
  return layout && { lesson, layout };
}

export function resolveReference(lesson: Lesson, ref: QuerySampleReference) {
  if (
    ref?.version !== 1 ||
    ref.lessonId !== lesson.id ||
    ref.sampleVersion !== lesson.sampleVersion ||
    ref.datasetId !== lesson.dataset.id ||
    ref.datasetVersion !== lesson.dataset.version ||
    ref.presetId !== lesson.presetId ||
    ref.settingsProfileId !== lesson.settingsProfile.id
  )
    return;
  return resolveExample(lesson, ref.layout);
}

// The URL only selects a versioned entry in the pinned catalog. Never spread
// incoming parameters into a query request or use a label/array index as an ID.
export function exampleFromUrl(
  params: URLSearchParams,
  key: "example" | "lesson",
) {
  if (
    [key, "sampleVersion", "layout"].some((k) => params.getAll(k).length !== 1)
  )
    return;
  const lesson = __FULL_PLAN_CATALOG__.find(
    (item) =>
      item.id === params.get(key) &&
      String(item.sampleVersion) === params.get("sampleVersion"),
  );
  return lesson && resolveExample(lesson, params.get("layout"));
}

export function exampleRoute(
  tool: "query" | "simulator",
  { lesson, layout }: Example,
) {
  const params = new URLSearchParams({ tool });
  if (tool === "simulator") params.set("view", "plans");
  params.set(tool === "query" ? "example" : "lesson", lesson.id);
  params.set("sampleVersion", String(lesson.sampleVersion));
  params.set("layout", layout.id);
  return `/?${params}`;
}
