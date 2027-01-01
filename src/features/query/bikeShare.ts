import type { DatasetManifest, OptimizerSettings } from "./engine";

// Lead with the two layouts of the Peak hour counts lesson.
function sampleRank(id: string) {
  if (id === "hourly-peak") return 0;
  if (id === "hourly-peak-join") return 1;
  return 2;
}

export function prioritizePeakHours(
  manifest: DatasetManifest,
): DatasetManifest {
  if (manifest.dataset.id !== "bike-share") return manifest;
  return {
    ...manifest,
    presets: [...manifest.presets].sort(
      (a, b) => sampleRank(a.id) - sampleRank(b.id),
    ),
  };
}

export function dataLayoutLabel(rangeLayout: boolean) {
  return rangeLayout ? "4 sorted station ranges" : "2 mixed-station partitions";
}

export const sortedScanSettings = {
  repartition_file_scans: false,
  preserve_file_partitions: 4,
};

export function sampleSettings(
  preset?: DatasetManifest["presets"][number],
  rangeLayout = preset?.rangeLayout === true,
) {
  let optimizerText = "";
  if (preset?.id === "hourly-peak")
    optimizerText = "subset_repartition_threshold = 0";
  if (preset?.id === "hourly-peak-join")
    optimizerText = "hash_join_single_partition_threshold = 0";
  if (__CUSTOM_PLANS_ENABLED__ && rangeLayout && optimizerText) {
    for (const [key, value] of Object.entries(sortedScanSettings))
      optimizerText += `\n${key} = ${value}`;
  }
  return {
    rangeLayout,
    // Switching layouts compares the same target, not the source counts.
    targetPartitions: preset?.rangeLayout ? "4" : "2",
    optimizerText,
  };
}

export function optimizerOverrides(values: OptimizerSettings = {}) {
  return Object.entries(values).filter(([, value]) => value !== undefined);
}
