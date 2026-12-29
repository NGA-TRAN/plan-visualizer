// Navigation Items Generator
// Generates navigation items for the sidebar

import type { NavigationItem } from "@/types";
import { alphaLabel } from "@/features/navigation/components/AlphaToolLabel";
import { optionalTools } from "@/features/navigation/toolRoutes";

// =============================================================================
// Navigation Items
// =============================================================================

export function generateNavigationItems(): NavigationItem[] {
  const items = [
    {
      id: "nav-plan-visualizer",
      label: "Plan Visualizer",
      icon: "workflow",
      route: "/",
    },
  ];
  for (const tool of optionalTools) {
    items.push({
      id: `nav-${tool.id}`,
      label: alphaLabel(tool.name),
      icon: tool.icon,
      route: tool.route,
    });
  }
  return items;
}

// =============================================================================
// Combined Seed Function
// =============================================================================

export interface SeedData {
  navigationItems: NavigationItem[];
}

export function generateSeedData(): SeedData {
  const navigationItems = generateNavigationItems();

  return {
    navigationItems,
  };
}
