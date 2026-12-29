// Navigation Hook
// Provides navigation state and actions

import { useAppStore, useNavigationItems, useSidebarCollapsed } from "@/store";
import { useLocation } from "react-router-dom";
import { activeTool } from "../toolRoutes";

export function useNavigation() {
  const location = useLocation();
  const navigationItems = useNavigationItems();
  const sidebarCollapsed = useSidebarCollapsed();
  const mobileNavOpen = useAppStore((state) => state.mobileNavOpen);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const toggleMobileNav = useAppStore((state) => state.toggleMobileNav);
  const closeMobileNav = useAppStore((state) => state.closeMobileNav);

  const currentPath = activeTool(location)?.route ?? location.pathname;
  const isActiveRoute = (route?: string) => currentPath === route;

  // Check if any child route is active
  const hasActiveChild = (item: { children?: Array<{ route?: string }> }) => {
    if (!item.children) return false;
    return item.children.some((child) => isActiveRoute(child.route));
  };

  return {
    navigationItems,
    sidebarCollapsed,
    mobileNavOpen,
    toggleSidebar,
    toggleMobileNav,
    closeMobileNav,
    isActiveRoute,
    hasActiveChild,
    currentPath,
  };
}
