"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { useReducedMotion } from "framer-motion";
import { Minus, Plus, Scan, ImageDown, FileCode2 } from "lucide-react";
import { COL_W, FlowNode, Flowchart, ROW_H } from "@/lib/interpreter";
import { NodeBadge, VisualState } from "@/lib/visual-state";
import { exportFlowchartImage } from "@/lib/export-image";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";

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

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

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

  // export the flowchart as a PNG / SVG image (theme-aware background)
  const exportImage = useCallback(
    (format: "png" | "svg") => {
      const svg = svgRef.current;
      if (!svg) return;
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

  const sectionMap = useMemo(() => {
    const m = new Map<string, { startY: number; label: string; kind: string }>();
    for (const s of flow.sections) m.set(s.id, s);
    return m;
  }, [flow]);

  const geomOf = useMemo(() => {
    const m = new Map<string, Geom>();
    for (const node of flow.nodes.values()) {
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
  }, [flow, sectionMap]);

  const totalHeight = useMemo(() => {
    const last = flow.sections[flow.sections.length - 1];
    return last ? last.startY + last.height + 16 : 400;
  }, [flow]);
  const totalWidth = useMemo(() => Math.max(680, ...flow.sections.map((s) => s.cols * COL_W)), [flow]);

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

  // auto-scroll the container so the active node is centered
  useEffect(() => {
    if (!activeNodeId) return;
    const node = flow.nodes.get(activeNodeId);
    if (!node) return;
    const g = geomOf.get(activeNodeId);
    const el = containerRef.current;
    if (!g || !el) return;
    const targetTop = Math.max(0, g.cy * zoom - el.clientHeight / 2);
    const targetLeft = Math.max(0, g.cx * zoom - el.clientWidth / 2);
    el.scrollTo({ top: targetTop, left: targetLeft, behavior: "smooth" });
  }, [activeNodeId, flow, geomOf, zoom]);

  return (
    <div className="relative h-full w-full">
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

        {/* edges */}
        {flow.edges.map((edge) => {
          const from = geomOf.get(edge.from);
          const to = geomOf.get(edge.to);
          if (!from || !to) return null;
          const { d, lp } = edgeGeometry(edge, from, to);
          const isActive =
            (activeNodeId != null && (edge.from === activeNodeId || edge.to === activeNodeId)) ?? false;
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
          if (!lastId || !flow.edges.some((e) => e.id === lastId)) return null;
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
        {[...flow.nodes.values()].map((node) => {
          const g = geomOf.get(node.id)!;
          const active = node.id === activeNodeId;
          const visited = visitedIds.has(node.id) && !active;
          const selected = node.id === selectedNodeId;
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
                stroke={c.stroke}
                strokeWidth={active || selected ? 2.5 : 1.5}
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
          </svg>
        </div>
      </div>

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
  );
}

export type { FlowNode };
