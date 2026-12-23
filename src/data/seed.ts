// Navigation Items Generator
// Generates navigation items for the sidebar

import type { NavigationItem } from "@/types";
import { QUERY_ENGINE_LABEL } from "@/features/navigation/components/QueryEngineLabel";
import { QUERY_ROUTE } from "@/features/navigation/queryRoute";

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
  if (__LOCAL_QUERY_ENGINE__) {
    items.push({
      id: "nav-query",
      label: QUERY_ENGINE_LABEL,
      icon: "database",
      route: QUERY_ROUTE,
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
