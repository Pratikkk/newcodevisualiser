"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { useReducedMotion } from "framer-motion";
import {
  Minus,
  Plus,
  Scan,
  ImageDown,
  FileCode2,
  Search,
  ChevronUp,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Crosshair,
  X,
} from "lucide-react";
import { COL_W, FlowNode, Flowchart, ROW_H } from "@/lib/interpreter";
import { NodeBadge, VisualState } from "@/lib/visual-state";
import { exportFlowchartImage } from "@/lib/export-image";
import {
  buildCollapsedView,
  deriveGraphIndex,
  deriveLoopFrames,
  searchNodes,
  LoopFrame,
} from "@/lib/graph-scale";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Geom {
  cx: number;
  cy: number;
  w: number;
  h: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const SIZES: Record<string, { w: number; h: number }> = {
  start: { w: 150, h: 42 },
  end: { w: 150, h: 42 },
  process: { w: 200, h: 48 },
  io: { w: 200, h: 48 },
  decision: { w: 224, h: 78 },
  return: { w: 180, h: 44 },
  break: { w: 110, h: 36 },
  continue: { w: 110, h: 36 },
  join: { w: 16, h: 16 },
};

function wrapLabel(label: string, maxChars: number): string[] {
  if (!label) return [];
  const words = label.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars && cur) {
      lines.push(cur.trim());
      cur = w;
    } else {
      cur = (cur + " " + w).trim();
    }
    // hard break for very long tokens
    while (cur.length > maxChars + 6) {
      lines.push(cur.slice(0, maxChars));
      cur = cur.slice(maxChars);
    }
  }
  if (cur) lines.push(cur.trim());
  return lines.slice(0, 4);
}

interface NodeColor {
  fill: string;
  stroke: string;
  text: string;
}

// SVG node colors are applied as attributes, so Tailwind dark: classes can't
// be used directly — instead keep light/dark tables and pick one from the
// resolved theme (SSR renders the light palette first to avoid flicker).
const NODE_COLORS: Record<
  "light" | "dark",
  {
    active: Record<string, NodeColor>;
    visited: Record<string, NodeColor>;
    idle: Record<string, NodeColor>;
  }
> = {
  light: {
    active: {
      decision: { fill: "#fef3c7", stroke: "#d97706", text: "#92400e" },
      io: { fill: "#d1fae5", stroke: "#059669", text: "#064e3b" },
      return: { fill: "#ffe4e6", stroke: "#e11d48", text: "#881337" },
      break: { fill: "#ffedd5", stroke: "#ea580c", text: "#9a3412" },
      startEnd: { fill: "#334155", stroke: "#0f172a", text: "#ffffff" },
      default: { fill: "#d1fae5", stroke: "#059669", text: "#064e3b" },
    },
    visited: {
      decision: { fill: "#fffbeb", stroke: "#f59e0b", text: "#b45309" },
      io: { fill: "#ecfdf5", stroke: "#10b981", text: "#047857" },
      return: { fill: "#fff1f2", stroke: "#fb7185", text: "#9f1239" },
      startEnd: { fill: "#475569", stroke: "#1e293b", text: "#ffffff" },
      default: { fill: "#f0fdf4", stroke: "#6ee7b7", text: "#065f46" },
    },
    idle: {
      decision: { fill: "#fffbeb", stroke: "#d6d3d1", text: "#78716c" },
      io: { fill: "#f7fee7", stroke: "#d6d3d1", text: "#78716c" },
      return: { fill: "#fff1f2", stroke: "#d6d3d1", text: "#78716c" },
      break: { fill: "#fff7ed", stroke: "#d6d3d1", text: "#78716c" },
      start: { fill: "#1e293b", stroke: "#0f172a", text: "#e2e8f0" },
      end: { fill: "#475569", stroke: "#334155", text: "#e2e8f0" },
      default: { fill: "#ffffff", stroke: "#d6d3d1", text: "#57534e" },
    },
  },
  dark: {
    active: {
      decision: { fill: "#451a03", stroke: "#f59e0b", text: "#fcd34d" },
      io: { fill: "#022c22", stroke: "#10b981", text: "#6ee7b7" },
      return: { fill: "#4c0519", stroke: "#f43f5e", text: "#fda4af" },
      break: { fill: "#431407", stroke: "#f97316", text: "#fdba74" },
      startEnd: { fill: "#1e293b", stroke: "#64748b", text: "#f8fafc" },
      default: { fill: "#022c22", stroke: "#10b981", text: "#6ee7b7" },
    },
    visited: {
      decision: { fill: "#451a03", stroke: "#f59e0b", text: "#fbbf24" },
      io: { fill: "#022c22", stroke: "#10b981", text: "#34d399" },
      return: { fill: "#4c0519", stroke: "#fb7185", text: "#fda4af" },
      startEnd: { fill: "#334155", stroke: "#64748b", text: "#f8fafc" },
      default: { fill: "#022c22", stroke: "#34d399", text: "#6ee7b7" },
    },
    idle: {
      decision: { fill: "#451a03", stroke: "#52525b", text: "#a1a1aa" },
      io: { fill: "#1a2e05", stroke: "#52525b", text: "#a1a1aa" },
      return: { fill: "#4c0519", stroke: "#52525b", text: "#a1a1aa" },
      break: { fill: "#431407", stroke: "#52525b", text: "#a1a1aa" },
      start: { fill: "#1e293b", stroke: "#64748b", text: "#f8fafc" },
      end: { fill: "#334155", stroke: "#64748b", text: "#f8fafc" },
      default: { fill: "#27272a", stroke: "#52525b", text: "#d4d4d8" },
    },
  },
};

function nodeFill(kind: string, active: boolean, visited: boolean, dark: boolean): NodeColor {
  const palette = dark ? NODE_COLORS.dark : NODE_COLORS.light;
  if (active) {
    switch (kind) {
      case "decision":
        return palette.active.decision;
      case "io":
        return palette.active.io;
      case "return":
        return palette.active.return;
      case "break":
      case "continue":
        return palette.active.break;
      case "start":
      case "end":
        return palette.active.startEnd;
      default:
        return palette.active.default;
    }
  }
  if (visited) {
    switch (kind) {
      case "decision":
        return palette.visited.decision;
      case "io":
        return palette.visited.io;
      case "return":
        return palette.visited.return;
      case "start":
      case "end":
        return palette.visited.startEnd;
      default:
        return palette.visited.default;
    }
  }
  switch (kind) {
    case "decision":
      return palette.idle.decision;
    case "io":
      return palette.idle.io;
    case "return":
      return palette.idle.return;
    case "break":
    case "continue":
      return palette.idle.break;
    case "start":
      return palette.idle.start;
    case "end":
      return palette.idle.end;
    default:
      return palette.idle.default;
  }
}

export function edgeGeometry(edge: { kind: string }, from: Geom, to: Geom): { d: string; lp?: [number, number] } {
  const vertical = Math.abs(from.cx - to.cx) < 2;
  switch (edge.kind) {
    case "main": {
      if (vertical) {
        return { d: `M ${from.cx} ${from.bottom} L ${to.cx} ${to.top}`, lp: [from.cx + 8, from.bottom + 14] };
      }
      const midY = (from.bottom + to.top) / 2;
      return {
        d: `M ${from.cx} ${from.bottom} L ${from.cx} ${midY} L ${to.cx} ${midY} L ${to.cx} ${to.top}`,
        lp: [from.cx + 8, from.bottom + 12],
      };
    }
    case "false": {
      if (vertical) {
        return { d: `M ${from.cx} ${from.bottom} L ${to.cx} ${to.top}`, lp: [from.cx + 8, from.bottom + 14] };
      }
      return {
        d: `M ${from.right} ${from.cy} L ${to.cx} ${from.cy} L ${to.cx} ${to.top}`,
        lp: [from.right + 8, from.cy - 10],
      };
    }
    case "loop": {
      const ym = from.bottom + 22;
      const lx = to.cx - 118;
      return {
        d: `M ${from.cx} ${from.bottom} L ${from.cx} ${ym} L ${lx} ${ym} L ${lx} ${to.cy} L ${to.left} ${to.cy}`,
      };
    }
    case "break": {
      const ym = Math.min(from.bottom + 20, to.top - 12);
      return {
        d: `M ${from.cx} ${from.bottom} L ${from.cx} ${ym} L ${to.cx} ${ym} L ${to.cx} ${to.top}`,
      };
    }
    default:
      return { d: `M ${from.cx} ${from.bottom} L ${to.cx} ${to.top}` };
  }
}

const BADGE_COLORS: Record<NodeBadge["tone"], Record<"light" | "dark", NodeColor>> = {
  true: {
    light: { fill: "#d1fae5", stroke: "#059669", text: "#065f46" },
    dark: { fill: "#064e3b", stroke: "#34d399", text: "#d1fae5" },
  },
  false: {
    light: { fill: "#ffe4e6", stroke: "#e11d48", text: "#9f1239" },
    dark: { fill: "#4c0519", stroke: "#f43f5e", text: "#fda4af" },
  },
  count: {
    light: { fill: "#fef3c7", stroke: "#d97706", text: "#92400e" },
    dark: { fill: "#451a03", stroke: "#f59e0b", text: "#fcd34d" },
  },
  out: {
    light: { fill: "#047857", stroke: "#047857", text: "#ecfdf5" },
    dark: { fill: "#064e3b", stroke: "#34d399", text: "#d1fae5" },
  },
  value: {
    light: { fill: "#334155", stroke: "#334155", text: "#e2e8f0" },
    dark: { fill: "#1e293b", stroke: "#64748b", text: "#f8fafc" },
  },
};

function badgeColors(tone: NodeBadge["tone"], dark: boolean): NodeColor {
  return dark ? BADGE_COLORS[tone].dark : BADGE_COLORS[tone].light;
}

interface Props {
  flow: Flowchart;
  activeNodeId: string | null;
  visitedIds: Set<string>;
  selectedNodeId: string | null;
  onSelect: (id: string) => void;
  /** derived badges + traversed-edge trail (see computeVisualState) */
  visual?: VisualState;
}

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 1.25;

/** below this node count, render everything (virtualization not worth it) */
const VIRTUALIZE_THRESHOLD = 400;
/** viewport margin (graph px) around the visible rect for rendering */
const VP_MARGIN = 240;
/** minimum node count before the minimap appears */
const MINIMAP_MIN_NODES = 40;

interface ViewRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const INITIAL_VP: ViewRect = { x0: 0, y0: 0, x1: 100000, y1: 100000 };

export function FlowChartCanvas({ flow, activeNodeId, visitedIds, selectedNodeId, onSelect, visual }: Props) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const { toast } = useToast();
  const [zoom, setZoom] = useState(1);
  const [panning, setPanning] = useState(false);
  const reducedMotion = useReducedMotion();
  const zoomRef = useRef(1);
  const panStart = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);

  // ---- scalability state -------------------------------------------------
  const [collapsedFrames, setCollapsedFrames] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [searchCursor, setSearchCursor] = useState(0);
  const [sectionValue, setSectionValue] = useState<string>("");
  const [vp, setVp] = useState<ViewRect>(INITIAL_VP);
  const [exporting, setExporting] = useState(false);
  const vpRaf = useRef<number | null>(null);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  // reset per-flow transient state when a new flowchart arrives
  useEffect(() => {
    setCollapsedFrames(new Set());
    setSearchQuery("");
    setSearchCursor(0);
    setSectionValue("");
    setVp(INITIAL_VP);
  }, [flow]);

  // ---- derived graph state (memoized per flow / collapse change only) -----
  const index = useMemo(() => deriveGraphIndex(flow), [flow]);
  const frames = useMemo(() => deriveLoopFrames(flow, index), [flow, index]);
  const view = useMemo(
    () => buildCollapsedView(flow, index, frames, collapsedFrames),
    [flow, index, frames, collapsedFrames],
  );

  // active/visited ids remapped through collapsed frame proxies so playback
  // inside a hidden loop body still highlights the collapsed summary node
  const activeVisible = useMemo(() => {
    if (!activeNodeId) return null;
    return view.hiddenToProxy.get(activeNodeId) ?? activeNodeId;
  }, [activeNodeId, view]);
  const visitedVisible = useMemo(() => {
    const s = new Set<string>();
    for (const id of visitedIds) s.add(view.hiddenToProxy.get(id) ?? id);
    return s;
  }, [visitedIds, view]);

  const sectionMap = useMemo(() => {
    const m = new Map<string, { startY: number; label: string; kind: string }>();
    for (const s of flow.sections) m.set(s.id, s);
    return m;
  }, [flow]);

  const geomOf = useMemo(() => {
    const m = new Map<string, Geom>();
    for (const node of view.nodes) {
      const sec = sectionMap.get(node.section)!;
      const size = SIZES[node.kind] ?? SIZES.process;
      const cx = node.col * COL_W + COL_W / 2;
      const cy = sec.startY + node.row * ROW_H + ROW_H / 2;
      m.set(node.id, {
        cx,
        cy,
        w: size.w,
        h: size.h,
        top: cy - size.h / 2,
        bottom: cy + size.h / 2,
        left: cx - size.w / 2,
        right: cx + size.w / 2,
      });
    }
    return m;
  }, [view, sectionMap]);

  // dashed body rects for expanded (non-collapsed, visible) frames
  const frameBoxes = useMemo(() => {
    const boxes: { frame: LoopFrame; x0: number; y0: number; x1: number; y1: number }[] = [];
    for (const f of view.expandedFrames) {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const id of f.memberIds) {
        const g = geomOf.get(id);
        if (!g) continue;
        x0 = Math.min(x0, g.left);
        y0 = Math.min(y0, g.top);
        x1 = Math.max(x1, g.right);
        y1 = Math.max(y1, g.bottom);
      }
      if (isFinite(x0)) {
        boxes.push({ frame: f, x0: x0 - 14, y0: y0 - 28, x1: x1 + 14, y1: y1 + 14 });
      }
    }
    return boxes;
  }, [view.expandedFrames, geomOf]);

  // node search over ALL nodes — matches hidden inside collapsed frames
  // auto-expand their frame when navigated to (see effect below)
  const allIdSet = useMemo(() => new Set(index.nodeList.map((n) => n.id)), [index]);
  const searchHits = useMemo(
    () => searchNodes(index, searchQuery, allIdSet),
    [index, searchQuery, allIdSet],
  );
  const searchHitIds = useMemo(() => new Set(searchHits.map((n) => n.id)), [searchHits]);

  const totalHeight = useMemo(() => {
    const last = flow.sections[flow.sections.length - 1];
    return last ? last.startY + last.height + 16 : 400;
  }, [flow]);
  const totalWidth = useMemo(() => Math.max(680, ...flow.sections.map((s) => s.cols * COL_W)), [flow]);

  // ---- viewport tracking for virtualization ------------------------------
  const updateVp = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const z = zoomRef.current;
    setVp((prev) => {
      const next: ViewRect = {
        x0: el.scrollLeft / z,
        y0: el.scrollTop / z,
        x1: (el.scrollLeft + el.clientWidth) / z,
        y1: (el.scrollTop + el.clientHeight) / z,
      };
      if (
        Math.abs(prev.x0 - next.x0) < 4 &&
        Math.abs(prev.y0 - next.y0) < 4 &&
        Math.abs(prev.x1 - next.x1) < 4 &&
        Math.abs(prev.y1 - next.y1) < 4
      ) {
        return prev; // avoid re-render churn from scroll jitter
      }
      return next;
    });
  }, []);

  const scheduleVpUpdate = useCallback(() => {
    if (vpRaf.current != null) return;
    vpRaf.current = requestAnimationFrame(() => {
      vpRaf.current = null;
      updateVp();
    });
  }, [updateVp]);

  // track viewport on scroll, zoom changes, container resize, and flow swaps
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onScroll = () => scheduleVpUpdate();
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(() => scheduleVpUpdate());
    ro.observe(el);
    scheduleVpUpdate();
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
      if (vpRaf.current != null) {
        cancelAnimationFrame(vpRaf.current);
        vpRaf.current = null; // allow future scheduled updates after re-mount
      }
    };
  }, [scheduleVpUpdate, flow]);

  useEffect(() => {
    scheduleVpUpdate();
  }, [zoom, scheduleVpUpdate]);

  // ---- virtualized rendering sets ----------------------------------------
  const renderAll = exporting || view.nodes.length <= VIRTUALIZE_THRESHOLD;

  const visibleNodes = useMemo(() => {
    if (renderAll) return view.nodes;
    return view.nodes.filter((n) => {
      const g = geomOf.get(n.id);
      if (!g) return false;
      return (
        g.right >= vp.x0 - VP_MARGIN &&
        g.left <= vp.x1 + VP_MARGIN &&
        g.bottom >= vp.y0 - VP_MARGIN &&
        g.top <= vp.y1 + VP_MARGIN
      );
    });
  }, [view, geomOf, vp, renderAll]);

  const visibleEdges = useMemo(() => {
    if (renderAll) return view.edges;
    return view.edges.filter((e) => {
      const a = geomOf.get(e.from);
      const b = geomOf.get(e.to);
      if (!a || !b) return false;
      const lo = Math.min(a.left, b.left) - VP_MARGIN;
      const hi = Math.max(a.right, b.right) + VP_MARGIN;
      const ty = Math.min(a.top, b.top) - VP_MARGIN;
      const by = Math.max(a.bottom, b.bottom) + VP_MARGIN;
      return hi >= vp.x0 && lo <= vp.x1 && by >= vp.y0 && ty <= vp.y1;
    });
  }, [view, geomOf, vp, renderAll]);

  // zoom level that fits the whole flowchart inside the visible container
  const fitZoom = useCallback((): number => {
    const el = containerRef.current;
    if (!el) return 1;
    const z = Math.min(
      (el.clientWidth - 24) / totalWidth,
      (el.clientHeight - 24) / totalHeight,
    );
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
  }, [totalWidth, totalHeight]);

  const applyZoom = useCallback((nzRaw: number, anchor?: { x: number; y: number }) => {
    const nz = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nzRaw));
    const el = containerRef.current;
    if (!el) {
      setZoom(nz);
      return;
    }
    const rect = el.getBoundingClientRect();
    const px = anchor ? anchor.x - rect.left : el.clientWidth / 2;
    const py = anchor ? anchor.y - rect.top : el.clientHeight / 2;
    const oz = zoomRef.current;
    if (Math.abs(nz - oz) < 1e-9) return;
    // keep the anchored content point fixed under the cursor/viewport center
    const ox = (el.scrollLeft + px) / oz;
    const oy = (el.scrollTop + py) / oz;
    // update the ref synchronously so rapid wheel events / quick clicks compose correctly
    zoomRef.current = nz;
    setZoom(nz);
    requestAnimationFrame(() => {
      el.scrollLeft = ox * nz - px;
      el.scrollTop = oy * nz - py;
    });
  }, []);

  // Ctrl/Cmd + wheel zooms around the cursor
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      applyZoom(zoomRef.current * (e.deltaY < 0 ? 1.1 : 1 / 1.1), { x: e.clientX, y: e.clientY });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [applyZoom]);

  // drag-to-pan on the canvas background (mouse only; touch keeps native scrolling)
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const target = e.target as Element;
    if (target.closest('[role="button"]')) return; // let node clicks through
    const el = containerRef.current;
    if (!el) return;
    panStart.current = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop };
    setPanning(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = panStart.current;
    const el = containerRef.current;
    if (!s || !el) return;
    el.scrollLeft = s.sl - (e.clientX - s.x);
    el.scrollTop = s.st - (e.clientY - s.y);
  };
  const endPan = () => {
    panStart.current = null;
    setPanning(false);
  };

  // ---- navigation helpers -------------------------------------------------
  const scrollToGraphPoint = useCallback(
    (gx: number, gy: number, behavior: ScrollBehavior = "smooth") => {
      const el = containerRef.current;
      if (!el) return;
      const z = zoomRef.current;
      el.scrollTo({
        top: Math.max(0, gy * z - el.clientHeight / 2),
        left: Math.max(0, gx * z - el.clientWidth / 2),
        behavior,
      });
    },
    [],
  );

  const scrollToSection = useCallback(
    (sectionId: string) => {
      const sec = flow.sections.find((s) => s.id === sectionId);
      if (!sec) return;
      scrollToGraphPoint(0, sec.startY + 10);
    },
    [flow, scrollToGraphPoint],
  );

  // auto-scroll the container so the active node is centered (respects frames:
  // an active node hidden inside a collapsed frame scrolls to its proxy)
  useEffect(() => {
    if (!activeVisible) return;
    const g = geomOf.get(activeVisible);
    if (!g) return;
    scrollToGraphPoint(g.cx, g.cy);
  }, [activeVisible, geomOf, scrollToGraphPoint]);

  // keep the current search hit in view; if the hit is hidden inside a
  // collapsed loop frame, expand that frame first (scroll lands on its proxy,
  // which sits at the body position, so the hit is in view right after)
  useEffect(() => {
    if (searchHits.length === 0) return;
    const node = searchHits[Math.min(searchCursor, searchHits.length - 1)];
    let targetId = node.id;
    if (view.hiddenIds.has(node.id)) {
      const frame = frames.find((fr) => fr.memberIds.includes(node.id));
      if (frame) {
        targetId = `proxy:${frame.decisionId}`;
        if (collapsedFrames.has(frame.id)) {
          setCollapsedFrames((prev) => {
            const next = new Set(prev);
            next.delete(frame.id);
            return next;
          });
        }
      }
    }
    const g = geomOf.get(targetId);
    if (g) scrollToGraphPoint(g.cx, g.cy);
  }, [searchCursor, searchHits, view.hiddenIds, frames, collapsedFrames, geomOf, scrollToGraphPoint]);

  const cycleSearch = useCallback(
    (dir: 1 | -1) => {
      if (searchHits.length === 0) return;
      setSearchCursor((c) => {
        const n = searchHits.length;
        return dir === 1 ? (c + 1) % n : (c - 1 + n) % n;
      });
    },
    [searchHits.length],
  );

  const toggleFrame = useCallback((frameId: string) => {
    setCollapsedFrames((prev) => {
      const next = new Set(prev);
      if (next.has(frameId)) next.delete(frameId);
      else next.add(frameId);
      return next;
    });
  }, []);

  const collapseAllFrames = useCallback(() => {
    setCollapsedFrames((prev) => (prev.size >= frames.length ? new Set() : new Set(frames.map((f) => f.id))));
  }, [frames]);

  const focusActiveSection = useCallback(() => {
    if (!activeVisible) return;
    const node = view.nodes.find((n) => n.id === activeVisible);
    if (node) scrollToSection(node.section);
  }, [activeVisible, view.nodes, scrollToSection]);

  // ---- export (renders the FULL graph offscreen first) --------------------
  const exportImage = useCallback(
    (format: "png" | "svg") => {
      setExporting(true);
      // double rAF: let React paint the full (unvirtualized) graph before capture
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const svg = svgRef.current;
          try {
            if (svg) {
              const background = isDark ? "#18181b" : "#ffffff";
              const filename = format === "png" ? "flowchart.png" : "flowchart.svg";
              exportFlowchartImage(svg, format, filename, background)
                .then(() => {
                  toast({
                    title: format === "png" ? "PNG downloaded" : "SVG downloaded",
                    description: `${filename} captures the flowchart exactly as it looks now.`,
                  });
                })
                .catch(() => {
                  toast({
                    title: "Export failed",
                    description: "Your browser blocked the image download. Try a different browser.",
                  });
                });
            }
          } finally {
            setExporting(false);
          }
        }),
      );
    },
    [isDark, toast],
  );

  // the command palette triggers exports through a window event (it has no
  // direct handle on this component's refs)
  useEffect(() => {
    const onExport = (e: Event) => {
      const format = (e as CustomEvent<string>).detail === "svg" ? "svg" : "png";
      exportImage(format);
    };
    window.addEventListener("cv-export-flowchart", onExport);
    return () => window.removeEventListener("cv-export-flowchart", onExport);
  }, [exportImage]);

  // ---- minimap -------------------------------------------------------------
  const showMinimap = view.nodes.length >= MINIMAP_MIN_NODES;
  // non-uniform fit: tall/wide graphs squash into a fixed box (classic minimap)
  const MM_W = 150;
  const MM_H = 170;
  const mmSx = totalWidth > 0 ? MM_W / totalWidth : 1;
  const mmSy = totalHeight > 0 ? MM_H / totalHeight : 1;
  const mmDots = useMemo(() => {
    if (!showMinimap || view.nodes.length > 1200) return [];
    return view.nodes.map((n) => {
      const g = geomOf.get(n.id)!;
      return { id: n.id, x: g.cx * mmSx, y: g.cy * mmSy };
    });
  }, [showMinimap, view.nodes, geomOf, mmSx, mmSy]);

  const minimapNav = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const gx = (e.clientX - rect.left) / mmSx;
      const gy = (e.clientY - rect.top) / mmSy;
      const z = zoomRef.current;
      el.scrollTo({
        top: Math.max(0, gy * z - el.clientHeight / 2),
        left: Math.max(0, gx * z - el.clientWidth / 2),
      });
    },
    [mmSx, mmSy],
  );

  const toolbarVisible = index.nodeList.length >= 15 || frames.length > 0;

  return (
    <div className="flex h-full w-full flex-col">
      {/* toolbar: function navigation, search, loop collapsing */}
      {toolbarVisible && (
        <div
          className="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-zinc-50/80 px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-950/60"
          role="toolbar"
          aria-label="Flowchart navigation, search and grouping"
        >
          <Select
            value={sectionValue}
            onValueChange={(v) => {
              setSectionValue(v);
              scrollToSection(v);
            }}
          >
            <SelectTrigger className="h-8 w-[180px] shrink-0 border-zinc-300 bg-white text-xs dark:border-zinc-700 dark:bg-zinc-900" aria-label="Jump to a function or main program section">
              <SelectValue placeholder="Jump to function…" />
            </SelectTrigger>
            <SelectContent>
              {flow.sections.map((s) => (
                <SelectItem key={s.id} value={s.id} className="text-xs">
                  {s.kind === "main" ? "main program" : `function ${s.label}`}
                  <span className="ml-2 text-zinc-400">{index.bySection.get(s.id)?.length ?? 0} nodes</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-zinc-600 hover:text-emerald-700 dark:text-zinc-300 dark:hover:text-emerald-400"
            aria-label="Center view on the section containing the active step"
            title="Center on active function"
            onClick={focusActiveSection}
            disabled={!activeVisible}
          >
            <Crosshair className="h-4 w-4" />
          </Button>

          <div className="flex min-w-[170px] flex-1 items-center gap-1">
            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden />
            <Input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchCursor(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  cycleSearch(e.shiftKey ? -1 : 1);
                } else if (e.key === "Escape") {
                  setSearchQuery("");
                }
              }}
              placeholder="Search nodes…"
              className="h-8 border-zinc-300 bg-white text-xs dark:border-zinc-700 dark:bg-zinc-900"
              aria-label="Search flowchart nodes by label or line"
            />
            {searchQuery && (
              <>
                <span className="shrink-0 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400" role="status">
                  {searchHits.length === 0 ? "0" : `${Math.min(searchCursor, searchHits.length - 1) + 1}/${searchHits.length}`}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  aria-label="Previous search match"
                  onClick={() => cycleSearch(-1)}
                  disabled={searchHits.length === 0}
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  aria-label="Next search match"
                  onClick={() => cycleSearch(1)}
                  disabled={searchHits.length === 0}
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery("")}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </>
            )}
          </div>

          {frames.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 shrink-0 gap-1.5 text-xs"
              onClick={collapseAllFrames}
              aria-label={collapsedFrames.size >= frames.length ? "Expand all collapsed loop bodies" : "Collapse every loop body into a summary node"}
              title={collapsedFrames.size >= frames.length ? "Expand all loop bodies" : "Collapse all loop bodies"}
            >
              {collapsedFrames.size >= frames.length ? (
                <ChevronsUpDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronsDownUp className="h-3.5 w-3.5" />
              )}
              {collapsedFrames.size >= frames.length
                ? "Expand loops"
                : `Collapse loops (${frames.length})`}
            </Button>
          )}

          {!renderAll && (
            <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400" role="status" title="Only the nodes near the viewport are rendered for performance">
              {visibleNodes.length}/{view.nodes.length} nodes drawn
            </span>
          )}
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        <div
          ref={containerRef}
          className={`h-full w-full overflow-auto fc-scroll ${panning ? "cursor-grabbing select-none" : ""}`}
          role="region"
          aria-label="Execution flowchart"
          onDoubleClick={(e) => {
            // double-clicking the canvas background fits the whole chart
            if ((e.target as Element).closest('[role="button"]')) return;
            applyZoom(fitZoom());
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPan}
          onPointerLeave={endPan}
        >
          <div style={{ width: totalWidth * zoom, height: totalHeight * zoom }}>
            <svg
              ref={svgRef}
              width={totalWidth}
              height={totalHeight}
              className="block cursor-grab"
              style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }}
            >
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill={isDark ? "#52525b" : "#a8a29e"} />
          </marker>
          <marker id="arrow-loop" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#f59e0b" />
          </marker>
          <marker id="arrow-break" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#fb7185" />
          </marker>
          <marker id="arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#059669" />
          </marker>
        </defs>

        {/* section titles */}
        {flow.sections.map((sec) => (
          <g key={`title-${sec.id}`}>
            <text
              x={8}
              y={sec.startY - 10}
              className="fill-zinc-400 font-semibold"
              fontSize={11}
              style={{ letterSpacing: "0.08em", textTransform: "uppercase" }}
            >
              {sec.kind === "main" ? "main program" : `function ${sec.label}`}
            </text>
            <line x1={8} y1={sec.startY - 4} x2={totalWidth - 8} y2={sec.startY - 4} stroke={isDark ? "#3f3f46" : "#e7e5e4"} strokeDasharray="4 4" />
          </g>
        ))}

        {/* expanded loop-frame bodies (dashed group rects, behind everything) */}
        {frameBoxes.map(({ frame, x0, y0, x1, y1 }) => (
          <g key={`frame-${frame.id}`}>
            <rect
              x={x0}
              y={y0}
              width={x1 - x0}
              height={y1 - y0}
              rx={12}
              fill={isDark ? "rgba(245,158,11,0.05)" : "rgba(245,158,11,0.06)"}
              stroke={isDark ? "#a16207" : "#f59e0b"}
              strokeDasharray="7 5"
              strokeWidth={1.4}
              pointerEvents="none"
            />
            {/* clickable header collapses the frame */}
            <g
              role="button"
              tabIndex={0}
              aria-label={`Collapse loop body (${frame.memberIds.length} nodes): ${frame.label}`}
              onClick={() => toggleFrame(frame.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") toggleFrame(frame.id);
              }}
              className="cursor-pointer"
            >
              <rect x={x0} y={y0 - 2} width={Math.min(230, x1 - x0)} height={18} rx={6} fill="transparent" />
              <text x={x0 + 6} y={y0 + 11} fontSize={10.5} fontWeight={600} fill={isDark ? "#fbbf24" : "#b45309"}>
                loop · {frame.memberIds.length} nodes · click to collapse
              </text>
            </g>
          </g>
        ))}

        {/* edges */}
        {visibleEdges.map((edge) => {
          const from = geomOf.get(edge.from);
          const to = geomOf.get(edge.to);
          if (!from || !to) return null;
          const { d, lp } = edgeGeometry(edge, from, to);
          const isActive =
            (activeVisible != null && (edge.from === activeVisible || edge.to === activeVisible)) ?? false;
          const isLast = visual?.lastEdgeId === edge.id;
          const isTrail =
            !isActive && visual?.traversedEdges.has(edge.id) === true &&
            (edge.kind === "main" || edge.kind === "false");
          const stroke =
            isLast
              ? edge.kind === "loop"
                ? "#d97706"
                : edge.kind === "break"
                  ? "#e11d48"
                  : "#047857"
              : edge.kind === "loop"
                ? "#f59e0b"
                : edge.kind === "break"
                  ? "#fb7185"
                  : isActive
                    ? "#059669"
                    : isTrail
                      ? "#34d399"
                      : isDark
                        ? "#52525b"
                        : "#a8a29e";
          const marker =
            edge.kind === "loop"
              ? "url(#arrow-loop)"
              : edge.kind === "break"
                ? "url(#arrow-break)"
                : isActive || isTrail || isLast
                  ? "url(#arrow-active)"
                  : "url(#arrow)";
          const dash = edge.kind === "loop" || edge.kind === "break" ? "6 4" : undefined;
          const edgeLabelFill =
            edge.label === "true" ? (isDark ? "#34d399" : "#059669") : isDark ? "#fb7185" : "#e11d48";
          return (
            <g key={edge.id}>
              <path
                id={`fc-edge-${edge.id}`}
                d={d}
                fill="none"
                stroke={stroke}
                strokeWidth={isLast ? 2.8 : isActive ? 2.4 : isTrail ? 2 : 1.6}
                markerEnd={marker}
                strokeDasharray={isActive && !dash ? "8 6" : dash}
                className={`${isActive ? "fc-edge-flow" : ""} ${
                  isLast
                    ? edge.kind === "loop"
                      ? "fc-edge-last-loop"
                      : edge.kind === "break"
                        ? "fc-edge-last-break"
                        : "fc-edge-last"
                    : ""
                }`}
              />
              {edge.label && lp && (
                <text x={lp[0]} y={lp[1]} fontSize={11} fontWeight={700} fill={edgeLabelFill}>
                  {edge.label === "true" ? "T" : "F"}
                </text>
              )}
            </g>
          );
        })}

        {/* traveling execution pulse: dots glide along the edge just taken */}
        {(() => {
          if (reducedMotion) return null;
          const lastId = visual?.lastEdgeId;
          if (!lastId || !visibleEdges.some((e) => e.id === lastId)) return null;
          return (
            <g aria-hidden className="pointer-events-none">
              <circle r={4.5} fill="#059669" stroke={isDark ? "#18181b" : "#ffffff"} strokeWidth={1.2}>
                <animateMotion dur="0.85s" repeatCount="indefinite">
                  <mpath href={`#fc-edge-${lastId}`} />
                </animateMotion>
              </circle>
              <circle r={2.5} fill="#34d399" opacity={0.75}>
                <animateMotion dur="0.85s" begin="-0.42s" repeatCount="indefinite">
                  <mpath href={`#fc-edge-${lastId}`} />
                </animateMotion>
              </circle>
            </g>
          );
        })()}

        {/* nodes */}
        {visibleNodes.map((node) => {
          const g = geomOf.get(node.id)!;
          const isProxy = view.proxyIds.has(node.id);
          const active = node.id === activeVisible;
          const visited = visitedVisible.has(node.id) && !active;
          const selected = node.id === selectedNodeId;
          const searchHit = searchHitIds.has(node.id);
          const currentHit =
            searchHits.length > 0 && searchHits[Math.min(searchCursor, searchHits.length - 1)]?.id === node.id;
          const c = nodeFill(node.kind, active, visited, isDark);
          const lines = wrapLabel(node.label, node.kind === "decision" ? 17 : 22);
          const lineH = 15;
          const textY = g.cy - ((lines.length - 1) * lineH) / 2 + 4;
          const common = {
            id: `fc-node-${node.id}`,
            onClick: () => onSelect(node.id),
            className: `cursor-pointer transition-all duration-200 ${active ? "fc-active" : ""} ${visited ? "fc-node-pop" : ""}`,
            style: active ? { filter: "drop-shadow(0 0 6px rgba(5,150,105,0.55))" } : undefined,
          };

          let shape: React.ReactNode;
          if (node.kind === "decision") {
            const pts = `${g.cx},${g.top} ${g.right},${g.cy} ${g.cx},${g.bottom} ${g.left},${g.cy}`;
            shape = <polygon points={pts} fill={c.fill} stroke={c.stroke} strokeWidth={active || selected ? 2.5 : 1.5} />;
          } else if (node.kind === "io") {
            const sk = 14;
            const pts = `${g.left + sk},${g.top} ${g.right},${g.top} ${g.right - sk},${g.bottom} ${g.left},${g.bottom}`;
            shape = <polygon points={pts} fill={c.fill} stroke={c.stroke} strokeWidth={active || selected ? 2.5 : 1.5} />;
          } else if (node.kind === "join") {
            shape = <circle cx={g.cx} cy={g.cy} r={8} fill={c.fill} stroke={c.stroke} strokeWidth={1.5} />;
          } else if (node.kind === "start" || node.kind === "end") {
            shape = (
              <rect
                x={g.left}
                y={g.top}
                width={g.w}
                height={g.h}
                rx={21}
                fill={c.fill}
                stroke={c.stroke}
                strokeWidth={active || selected ? 2.5 : 1.5}
              />
            );
          } else {
            shape = (
              <rect
                x={g.left}
                y={g.top}
                width={g.w}
                height={g.h}
                rx={node.kind === "break" || node.kind === "continue" ? 10 : 8}
                fill={c.fill}
                stroke={isProxy ? "#f59e0b" : searchHit ? "#d97706" : c.stroke}
                strokeDasharray={isProxy ? "6 3" : undefined}
                strokeWidth={active || selected || isProxy || currentHit ? 2.5 : 1.5}
              />
            );
          }

          return (
            <g key={node.id} {...common} role="button" aria-label={node.label || node.kind}>
              {shape}
              {lines.map((ln, i) => (
                <text
                  key={i}
                  x={g.cx}
                  y={textY + i * lineH}
                  textAnchor="middle"
                  fontSize={node.kind === "break" || node.kind === "continue" ? 11 : 12.5}
                  fontWeight={active ? 700 : 500}
                  className="pointer-events-none select-none"
                  fill={c.text}
                  fontStyle={isProxy ? "italic" : undefined}
                  fontFamily="var(--font-geist-mono), ui-monospace, monospace"
                >
                  {ln}
                </text>
              ))}
              {/* value badges: decision result / iteration count / printed / computed value */}
              {(() => {
                const pills = visual?.badges.get(node.id);
                if (!pills || pills.length === 0) return null;
                const pillH = 17;
                const gap = 5;
                const fs = 10;
                const widths = pills.map((p) => p.text.length * 5.7 + 14);
                const total = widths.reduce((a, b) => a + b, 0) + gap * (pills.length - 1);
                let px = g.cx - total / 2;
                const py = g.bottom + 9;
                return pills.map((p, i) => {
                  const w = widths[i];
                  const x = px;
                  px += w + gap;
                  const col = badgeColors(p.tone, isDark);
                  return (
                    <g key={`badge-${i}`} className="pointer-events-none select-none">
                      <rect x={x} y={py} width={w} height={pillH} rx={pillH / 2} fill={col.fill} stroke={col.stroke} strokeWidth={1} />
                      <text
                        x={x + w / 2}
                        y={py + pillH / 2 + 3.5}
                        textAnchor="middle"
                        fontSize={fs}
                        fontWeight={700}
                        fill={col.text}
                        fontFamily="var(--font-geist-mono), ui-monospace, monospace"
                      >
                        {p.text}
                      </text>
                    </g>
                  );
                });
              })()}
            </g>
          );
        })}

        {/* current search hit ring */}
        {(() => {
          if (searchHits.length === 0) return null;
          const node = searchHits[Math.min(searchCursor, searchHits.length - 1)];
          const g = geomOf.get(node.id);
          if (!g) return null;
          return (
            <rect
              x={g.left - 7}
              y={g.top - 7}
              width={g.w + 14}
              height={g.h + 14}
              rx={10}
              fill="none"
              stroke="#d97706"
              strokeWidth={2}
              strokeDasharray="4 3"
              pointerEvents="none"
            />
          );
        })()}
          </svg>
        </div>
      </div>

      {/* minimap: overview + viewport window (appears on larger graphs) */}
      {showMinimap && (
        <div
          className="absolute bottom-3 left-3 z-10 overflow-hidden rounded-lg border border-zinc-200 bg-white/95 shadow-lg backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/95"
          style={{ width: MM_W + 8, height: MM_H + 8 }}
          role="region"
          aria-label="Flowchart minimap — click or drag to navigate"
          title="Minimap — click or drag to navigate"
        >
          <div
            className="h-full w-full cursor-crosshair"
            onPointerDown={(e) => {
              (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
              minimapNav(e);
            }}
            onPointerMove={(e) => {
              if (e.buttons & 1) minimapNav(e);
            }}
          >
            <svg width={MM_W} height={MM_H} className="pointer-events-none block">
              {flow.sections.map((sec) => (
                <rect
                  key={`mm-sec-${sec.id}`}
                  x={0}
                  y={sec.startY * mmSy}
                  width={MM_W}
                  height={Math.max(1, sec.height * mmSy)}
                  fill={isDark ? "#3f3f4622" : "#e7e5e455"}
                  stroke={isDark ? "#52525b88" : "#d6d3d1"}
                  strokeWidth={0.5}
                />
              ))}
              {mmDots.map((d) => (
                <circle
                  key={`mm-dot-${d.id}`}
                  cx={d.x}
                  cy={d.y}
                  r={2}
                  fill={visual?.badges.has(d.id) ? "#059669" : isDark ? "#71717a" : "#a8a29e"}
                />
              ))}
              <rect
                x={vp.x0 * mmSx}
                y={vp.y0 * mmSy}
                width={Math.max(2, (vp.x1 - vp.x0) * mmSx)}
                height={Math.max(2, (vp.y1 - vp.y0) * mmSy)}
                fill="rgba(5,150,105,0.12)"
                stroke="#059669"
                strokeWidth={1.2}
                rx={2}
              />
            </svg>
          </div>
        </div>
      )}

      {/* zoom controls - bottom right corner */}
      <div
        className="absolute bottom-3 right-3 z-10 flex flex-col items-center gap-0.5 rounded-xl border border-zinc-200 bg-white/95 p-1 shadow-lg backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/95"
        role="toolbar"
        aria-label="Flowchart zoom controls"
      >
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-zinc-600 hover:text-emerald-700 dark:text-zinc-300 dark:hover:text-emerald-400"
          aria-label="Download flowchart as PNG image"
          title="Download flowchart as PNG (2x resolution)"
          onClick={() => exportImage("png")}
        >
          <ImageDown className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-zinc-600 hover:text-emerald-700 dark:text-zinc-300 dark:hover:text-emerald-400"
          aria-label="Download flowchart as SVG image"
          title="Download flowchart as SVG (vector, infinitely zoomable)"
          onClick={() => exportImage("svg")}
        >
          <FileCode2 className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-zinc-600 hover:text-emerald-700 dark:text-zinc-300 dark:hover:text-emerald-400"
          aria-label="Fit the whole flowchart in view"
          title="Fit the whole flowchart in view (or double-click the canvas)"
          onClick={() => applyZoom(fitZoom())}
        >
          <Scan className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-zinc-600 hover:text-emerald-700 dark:text-zinc-300 dark:hover:text-emerald-400"
          aria-label="Zoom in"
          title="Zoom in (Ctrl + scroll)"
          onClick={() => applyZoom(zoomRef.current * ZOOM_STEP)}
          disabled={zoom >= MAX_ZOOM - 1e-9}
        >
          <Plus className="h-4 w-4" />
        </Button>
        <button
          type="button"
          onClick={() => applyZoom(1)}
          className="w-10 rounded-md py-0.5 text-center text-[11px] font-semibold text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          title="Reset zoom to 100%"
          aria-label="Reset zoom"
        >
          {Math.round(zoom * 100)}%
        </button>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-zinc-600 hover:text-emerald-700 dark:text-zinc-300 dark:hover:text-emerald-400"
          aria-label="Zoom out"
          title="Zoom out (Ctrl + scroll)"
          onClick={() => applyZoom(zoomRef.current / ZOOM_STEP)}
          disabled={zoom <= MIN_ZOOM + 1e-9}
        >
          <Minus className="h-4 w-4" />
        </Button>
      </div>
      </div>
    </div>
  );
}

export type { FlowNode };
