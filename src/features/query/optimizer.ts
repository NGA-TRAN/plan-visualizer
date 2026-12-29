import type { OptimizerSetting, OptimizerSettings } from "./engine";

// Older API v1 engines have no catalog. Keep their Bike share editor limited
// to the original five settings, never merge these into a newer catalog.
const legacyDefaults = {
  hash_join_single_partition_threshold: 4194304,
  hash_join_single_partition_threshold_rows: 131072,
  subset_repartition_threshold: 4,
  preserve_file_partitions: 0,
  enable_round_robin_repartition: true,
};
export const legacyOptimizerSettings: OptimizerSetting[] = Object.entries(
  legacyDefaults,
).map(([name, value]): OptimizerSetting => {
  const entry = { name, key: `datafusion.optimizer.${name}`, description: "" };
  return typeof value === "boolean"
    ? { ...entry, type: "boolean", default: value, constraints: {} }
    : {
        ...entry,
        type: "integer",
        default: value,
        constraints: { min: 0, max: 4294967295 },
      };
});

export function sameOptimizer(
  a: OptimizerSettings = {},
  b: OptimizerSettings = {},
) {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((key) => a[key] === b[key])
  );
}

// Keep text (including formatting and incomplete lines) in the editor.
// Only a fully validated, unprefixed settings object can reach the engine.
export function parseOptimizer(
  text: string,
  catalog: readonly OptimizerSetting[],
): {
  values: OptimizerSettings;
  error?: string;
} {
  const values: OptimizerSettings = {};
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const invalid = (message: string) => ({
      values: {},
      error: `Line ${index + 1}: ${message}`,
    });
    const match = /^([^=\s]+)\s*=\s*([^=\s]+)$/.exec(line.trim());
    if (!match) return invalid("Expected one name = value per line.");
    const setting = catalog.find(
      ({ name, key }) => match[1] === name || match[1] === key,
    );
    if (!setting) {
      return invalid(
        `Unsupported setting “${match[1]}”. See Supported settings.`,
      );
    }
    const { name } = setting;
    if (values[name] !== undefined) {
      return invalid(`Duplicate setting “${name}”. Keep only one value.`);
    }
    const value = match[2];
    if (setting.type === "boolean") {
      if (value !== "true" && value !== "false") {
        return invalid(`${name} must be true or false.`);
      }
      values[name] = value === "true";
    } else {
      const { min, max } = setting.constraints;
      const integer = Number(value);
      if (
        !/^-?\d+$/.test(value) ||
        !Number.isSafeInteger(integer) ||
        integer < min ||
        integer > max
      ) {
        return invalid(`${name} must be a whole number from ${min} to ${max}.`);
      }
      values[name] = integer;
    }
  }
  return { values };
}
