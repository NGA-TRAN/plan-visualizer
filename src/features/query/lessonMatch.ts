import type { Example, Lesson } from "@/features/navigation/fullPlans";
import { sortedScanSettings } from "./bikeShare";
import type { DatasetManifest, OptimizerSetting } from "./engine";
import type { parseOptimizer } from "./optimizer";

// Alpha.3 and alpha.4 share a dataset version and SQL, but not ride counts.
// Resolve the preset from this session's engine, never from navigation.
function lessonPreset(
  manifest: DatasetManifest,
  lesson: Lesson,
  catalog: OptimizerSetting[],
) {
  if (
    !manifest.rangeTables ||
    manifest.dataset.id !== lesson.dataset.id ||
    manifest.dataset.version !== lesson.dataset.version ||
    [manifest.tables, manifest.rangeTables].some(
      (tables) =>
        tables.find((table) => table.name === "rides")?.rowCount !==
        lesson.rideCount,
    ) ||
    Object.keys(lesson.settingsProfile.optimizer).some(
      (key) => !catalog.some(({ name }) => name === key),
    )
  )
    return;
  return manifest.presets.find(
    (preset) => preset.id === lesson.presetId && preset.sql === lesson.sql.text,
  );
}

export function matchLesson(
  manifest: DatasetManifest,
  draft: string,
  options: {
    rangeLayout: boolean;
    targetPartitions: string;
    batchSize: string;
  },
  optimizer: ReturnType<typeof parseOptimizer>,
  catalog: OptimizerSetting[],
): Example | undefined {
  if (optimizer.error) return;
  for (const lesson of __FULL_PLAN_CATALOG__) {
    if (lessonPreset(manifest, lesson, catalog)?.sql !== draft) continue;
    const profile = lesson.settingsProfile;
    const layout = lesson.layouts.find(
      (item) => item.rangeLayout === options.rangeLayout,
    );
    if (
      !layout ||
      Number(options.targetPartitions) !== profile.targetPartitions ||
      Number(options.batchSize) !== profile.batchSize
    )
      continue;
    // Accept the exact lesson profile and the verified four-range variant.
    // Never ignore arbitrary scan overrides or change the lesson's own draft.
    const matches = (expected: typeof profile.optimizer) =>
      catalog.every(
        ({ name, default: fallback }) =>
          (optimizer.values[name] ?? fallback) === (expected[name] ?? fallback),
      );
    if (
      matches(profile.optimizer) ||
      (__CUSTOM_PLANS_ENABLED__ &&
        options.rangeLayout &&
        profile.targetPartitions === 4 &&
        ["hourly-peak", "hourly-peak-join"].includes(lesson.presetId) &&
        matches({ ...profile.optimizer, ...sortedScanSettings }))
    )
      return { lesson, layout };
  }
}

export function resolveDraft(
  example: Example,
  datasets: DatasetManifest[],
  catalog: OptimizerSetting[],
) {
  const manifest = datasets.find(
    ({ dataset }) =>
      dataset.id === example.lesson.dataset.id &&
      dataset.version === example.lesson.dataset.version,
  );
  if (!manifest) return;
  const preset = lessonPreset(manifest, example.lesson, catalog);
  if (!preset) return;
  const profile = example.lesson.settingsProfile;
  const optimizerText = Object.entries(profile.optimizer)
    .map(([key, value]) => `${key} = ${value}`)
    .join("\n");
  return {
    manifest,
    editor: {
      draft: preset.sql,
      options: {
        rangeLayout: example.layout.rangeLayout,
        targetPartitions: String(profile.targetPartitions),
        batchSize: String(profile.batchSize),
        previewRows: String(profile.previewRows),
        optimizerText,
        optimizerOpen: !!optimizerText,
      },
    },
  };
}
