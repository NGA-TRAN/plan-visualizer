import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ExcalidrawScene } from "../types";
import { calculateElementBounds, CANVAS_OFFSETS } from "./usePlanConverter";

const STORAGE_KEY = "plan-visualizer-panel-input-height";
const DIVIDER = 32;
const MIN_INPUT = 120;
const MIN_DIAGRAM = 200;

function savedSplit() {
  try {
    const ratio = Number(localStorage.getItem(STORAGE_KEY));
    return ratio > 0 && ratio < 1 ? ratio : null;
  } catch {
    return null;
  }
}

export function useResizablePanels(
  scene: ExcalidrawScene | null,
  controlsHeight: number,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [manual, setManual] = useState(savedSplit);
  const [collapsed, setCollapsed] = useState(false);
  const [editing, setEditing] = useState<ExcalidrawScene | null>(null);
  const [{ width, height, editorMin }, setSize] = useState({
    width: 0,
    height: 0,
    editorMin: 0,
  });
  if (editing && editing !== scene) setEditing(null);

  useLayoutEffect(() => {
    const container = containerRef.current!;
    const measure = () => {
      if (container.clientHeight) {
        setSize({
          width: container.clientWidth,
          height: container.clientHeight,
          // The sample picker wraps at viewport breakpoints, independent
          // of how much space the sidebar occupies.
          editorMin:
            window.innerWidth < 1024
              ? 468
              : window.innerWidth < 1280
                ? 400
                : 340,
        });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const available = Math.max(MIN_INPUT + MIN_DIAGRAM, height - DIVIDER);
  const max = available - MIN_DIAGRAM;
  const clamp = (value: number) =>
    Math.min(max, Math.max(MIN_INPUT, Math.round(value)));
  const editHeight = clamp(
    Math.max(available * 0.4, editorMin + Math.max(0, controlsHeight - 32)),
  );

  // Size against the new diagram, not the input length (dumps can be encoded).
  // Switch layouts only if fitting at one-third scale (or the width limit)
  // would clip by more than a toolbar.
  const bounds = useMemo(
    () => scene && calculateElementBounds(scene.elements),
    [scene],
  );
  const diagramHeight = bounds
    ? (bounds.maxY - bounds.minY) *
        Math.min(1 / 3, width / Math.max(1, bounds.maxX - bounds.minX)) +
      CANVAS_OFFSETS.top +
      CANVAS_OFFSETS.bottom
    : 0;
  const needsRoom = diagramHeight > available - editHeight + 48;
  const compactHeight = clamp(width < 600 || controlsHeight > 36 ? 192 : 144);
  const autoHeight =
    needsRoom && !editing ? Math.min(editHeight, compactHeight) : editHeight;
  const inputHeight = manual === null ? autoHeight : clamp(manual * available);

  function resize(pixels: number | null) {
    const ratio = pixels === null ? null : clamp(pixels) / available;
    setManual(ratio);
    setEditing(null);
    try {
      if (ratio === null) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, String(ratio));
    } catch {
      // The in-memory split still works without browser storage.
    }
  }

  return {
    containerRef,
    collapsed,
    setCollapsed,
    manual: manual !== null,
    canReset: manual !== null || !!editing,
    compact: inputHeight < editHeight && inputHeight <= compactHeight,
    edit: () => setEditing(scene),
    resize,
    inputHeight,
    min: MIN_INPUT,
    max,
    dividerHeight: DIVIDER,
  };
}
