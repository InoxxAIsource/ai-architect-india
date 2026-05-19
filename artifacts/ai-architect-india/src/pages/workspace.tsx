import React, { useState, useEffect, useRef } from "react";
import { Layout } from "@/components/layout";
import { useGenerateArchitecture, useListGenerations, getListGenerationsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Loader2, Zap, History, Layers, ChevronRight, RotateCcw, AlertTriangle, Box, Map, GitBranch, Pencil, MousePointer } from "lucide-react";
import { ThreeViewer } from "@/components/ThreeViewer";

// ─── Types (mirrors layout-engine.ts) ────────────────────────────────────────

type RoomZone = "porch" | "parking" | "public" | "service" | "private" | "stair" | "corridor";

interface LayoutRoom {
  type: string; name: string;
  x: number; y: number; width: number; height: number;
  floor: number; area: number; zone: RoomZone;
}

interface WallSegment {
  x1: number; y1: number; x2: number; y2: number;
  type: "external" | "internal";
}

interface Staircase {
  x: number; y: number; width: number; height: number;
  connectsFloors: number[];
}

interface DoorSwing {
  cx: number; cy: number; width: number;
  wall: "N" | "S" | "E" | "W"; roomIdx: number;
}

interface WindowOpening {
  x1: number; y1: number; x2: number; y2: number;
  wall: "N" | "S" | "E" | "W"; floor: number;
}

interface AdjacencyEdge {
  fromRoom: number; toRoom: number;
  relationship: "direct" | "circulation" | "service";
}

interface CirculationNode {
  x: number; y: number; floor: number; type: string;
}

interface SpatialJson {
  plot: { width: number; depth: number; area: number; facing: string; city: string };
  rooms: LayoutRoom[];
  walls: WallSegment[];
  stairs: Staircase[];
  doors: DoorSwing[];
  windows: WindowOpening[];
  buildableZone: { x: number; y: number; width: number; height: number };
  setbacks: { front: number; rear: number; side_left: number; side_right: number };
  floors: number; building_type: string; total_built_area: number;
  adjacencyGraph: AdjacencyEdge[];
  circulationNodes: CirculationNode[];
}

interface ComplianceCheck {
  rule: string; status: "pass" | "fail" | "warn";
  value: number | string; limit: number | string;
}

interface ComplianceReport {
  overall_score: number; far_utilized: number; far_limit: number;
  ground_coverage: number; ground_coverage_limit: number;
  setback_front: number; setback_rear: number; setback_side: number;
  setback_front_required: number; setback_rear_required: number; setback_side_required: number;
  max_height: number; height_limit: number;
  parking_required: boolean; parking_provided: number;
  checks: ComplianceCheck[]; buildability_index: number;
  city: string; zoning: string; recommendations: string[];
}

// ─── Zone palette — light-background architectural style ──────────────────────

const ZONE_STYLE: Record<RoomZone, { fill: string; fillOpacity: number; label: string }> = {
  porch:    { fill: "#fef3c7", fillOpacity: 0.90, label: "ENTRY"   },
  parking:  { fill: "#d1d5db", fillOpacity: 0.85, label: "PARKING" },
  public:   { fill: "#fff8e1", fillOpacity: 0.92, label: "PUBLIC"  },
  service:  { fill: "#e0f2f1", fillOpacity: 0.88, label: "SERVICE" },
  private:  { fill: "#e3f2fd", fillOpacity: 0.88, label: "PRIVATE" },
  stair:    { fill: "#f3e5f5", fillOpacity: 0.88, label: "STAIR"   },
  corridor: { fill: "#eeeeee", fillOpacity: 0.85, label: "CIRC."   },
};

// ─── AI compute log ───────────────────────────────────────────────────────────

const AI_STEPS = [
  { id: "parse",       label: "Parsing site geometry",        color: "text-cyan-400"  },
  { id: "bylaws",      label: "Loading city bylaws",          color: "text-amber-400" },
  { id: "far",         label: "Evaluating FAR envelope",      color: "text-amber-400" },
  { id: "setback",     label: "Computing setback zones",      color: "text-green-400" },
  { id: "adjacency",   label: "Building adjacency graph",     color: "text-cyan-400"  },
  { id: "circulation", label: "Generating circulation paths", color: "text-cyan-400"  },
  { id: "vastu",       label: "Applying vastu constraints",   color: "text-amber-400" },
  { id: "walls",       label: "Generating wall system",       color: "text-green-400" },
  { id: "openings",    label: "Placing doors & windows",      color: "text-green-400" },
  { id: "compliance",  label: "Validating compliance",        color: "text-green-400" },
];

function AiComputeLog({ running }: { running: boolean }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!running) { setStep(0); return; }
    setStep(0);
    const iv = setInterval(() => {
      setStep((s) => { if (s >= AI_STEPS.length - 1) { clearInterval(iv); return s; } return s + 1; });
    }, 600);
    return () => clearInterval(iv);
  }, [running]);
  if (!running && step === 0) return null;
  return (
    <div className="space-y-1.5 py-2">
      {AI_STEPS.slice(0, Math.max(step + 1, 1)).map((st, i) => (
        <motion.div key={st.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }}
          className="flex items-center gap-2 font-mono text-xs">
          {i < step ? <span className="text-green-400">✓</span>
            : i === step && running ? <Loader2 className="w-3 h-3 text-primary animate-spin" />
            : <span className="text-muted-foreground/30">·</span>}
          <span className={i <= step ? st.color : "text-muted-foreground/30"}>{st.label}</span>
        </motion.div>
      ))}
    </div>
  );
}

// ─── Furniture symbols — dark-on-light architectural style ────────────────────

function BedSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const pH   = Math.min(h * 0.30, 20);
  const half = Math.max(4, (w - 8) / 2);
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="#efebe9" stroke="#5d4037" strokeWidth={0.8} rx="1" />
      <rect x={x + 1} y={y + 1} width={w - 2} height={pH} fill="#bcaaa4" />
      {w > 18 && (
        <>
          <rect x={x + 3}        y={y + 3} width={half} height={pH - 5} fill="#d7ccc8" rx="1" />
          <rect x={x + 5 + half} y={y + 3} width={half} height={pH - 5} fill="#d7ccc8" rx="1" />
        </>
      )}
      <rect x={x + 1} y={y + pH} width={w - 2} height={h - pH - 1} fill="#fafafa" stroke="#8d6e63" strokeWidth={0.3} />
    </g>
  );
}

function SofaSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const armW  = Math.max(4, w * 0.10);
  const backH = Math.min(h * 0.28, 13);
  return (
    <g>
      <rect x={x} y={y} width={w} height={backH} fill="#90a4ae" stroke="#455a64" strokeWidth={0.7} />
      <rect x={x}            y={y + backH} width={armW} height={h - backH} fill="#78909c" stroke="#455a64" strokeWidth={0.7} />
      <rect x={x + w - armW} y={y + backH} width={armW} height={h - backH} fill="#78909c" stroke="#455a64" strokeWidth={0.7} />
      <rect x={x + armW} y={y + backH + 1} width={w - armW * 2} height={h - backH - 2}
        fill="#cfd8dc" stroke="#455a64" strokeWidth={0.5} rx="1" />
    </g>
  );
}

function DiningSymbol({ cx, cy, w, h }: { cx: number; cy: number; w: number; h: number }) {
  const ex = Math.min(w * 0.26, 20);
  const ey = Math.min(h * 0.28, 16);
  const cs = Math.min(w * 0.11, 9);
  return (
    <g>
      <ellipse cx={cx} cy={cy} rx={ex} ry={ey} fill="#d7ccc8" stroke="#5d4037" strokeWidth={0.8} />
      <rect x={cx - cs / 2} y={cy - ey - cs}     width={cs} height={cs} fill="#a1887f" rx="1" />
      <rect x={cx - cs / 2} y={cy + ey}           width={cs} height={cs} fill="#a1887f" rx="1" />
      <rect x={cx - ex - cs} y={cy - cs / 2}      width={cs} height={cs} fill="#a1887f" rx="1" />
      <rect x={cx + ex}      y={cy - cs / 2}      width={cs} height={cs} fill="#a1887f" rx="1" />
    </g>
  );
}

function KitchenSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const ctW = Math.max(7, w * 0.20);
  const ctH = Math.max(7, h * 0.20);
  const br  = 2.2;
  return (
    <g>
      <rect x={x} y={y} width={ctW} height={h}  fill="#b2dfdb" stroke="#00695c" strokeWidth={0.6} />
      <rect x={x} y={y} width={w}   height={ctH} fill="#b2dfdb" stroke="#00695c" strokeWidth={0.6} />
      <circle cx={x + w * 0.52} cy={y + ctH * 0.5} r={br} fill="none" stroke="#00695c" strokeWidth={0.8} />
      <circle cx={x + w * 0.68} cy={y + ctH * 0.5} r={br} fill="none" stroke="#00695c" strokeWidth={0.8} />
      <circle cx={x + w * 0.52} cy={y + ctH * 1.6} r={br} fill="none" stroke="#00695c" strokeWidth={0.8} />
      <circle cx={x + w * 0.68} cy={y + ctH * 1.6} r={br} fill="none" stroke="#00695c" strokeWidth={0.8} />
    </g>
  );
}

function BathSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const bW = Math.min(w * 0.58, 24);
  const bH = Math.min(h * 0.42, 20);
  const tW = Math.min(w * 0.44, 18);
  const tH = Math.min(h * 0.36, 15);
  return (
    <g>
      <rect x={x + 2} y={y + 2} width={bW} height={bH} fill="#b2ebf2" stroke="#0097a7" strokeWidth={0.7} rx="3" />
      <ellipse cx={x + tW * 0.5 + 2} cy={y + h - tH * 0.5 - 2}
        rx={tW * 0.46} ry={tH * 0.46} fill="#e0f7fa" stroke="#0097a7" strokeWidth={0.7} />
    </g>
  );
}

function CarSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g>
      <rect x={x + w * 0.07} y={y + h * 0.10} width={w * 0.86} height={h * 0.80}
        fill="#cfd8dc" rx="4" stroke="#455a64" strokeWidth={0.9} />
      <rect x={x + w * 0.15} y={y + h * 0.20} width={w * 0.70} height={h * 0.40}
        fill="#90a4ae" rx="2" />
      <circle cx={x + w * 0.25} cy={y + h * 0.84} r={Math.min(w * 0.10, 8)}
        fill="#b0bec5" stroke="#37474f" strokeWidth={1} />
      <circle cx={x + w * 0.75} cy={y + h * 0.84} r={Math.min(w * 0.10, 8)}
        fill="#b0bec5" stroke="#37474f" strokeWidth={1} />
    </g>
  );
}

function StairBlock({ x, y, w, h, isUpper = false }: { x: number; y: number; w: number; h: number; isUpper?: boolean }) {
  const steps = Math.max(4, Math.floor(h / 7));
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="#e8e8e8" stroke="#424242" strokeWidth={0.9} />
      {Array.from({ length: steps }, (_, i) => (
        <line key={i} x1={x} y1={y + (i / steps) * h} x2={x + w} y2={y + (i / steps) * h}
          stroke="#424242" strokeWidth={0.5} />
      ))}
      <text x={x + w / 2} y={y + h / 2 + 3} textAnchor="middle"
        fill="#212121" fontSize="7" fontFamily="Arial, sans-serif" fontWeight="bold">
        {isUpper ? "↓ DN" : "↑ UP"}
      </text>
    </g>
  );
}

// ─── North arrow ──────────────────────────────────────────────────────────────

function NorthArrow({ x, y, size = 22 }: { x: number; y: number; size?: number }) {
  const hs = size / 2;
  return (
    <g transform={`translate(${x},${y})`}>
      <circle cx={0} cy={0} r={hs + 1} fill="white" stroke="#1a1a1a" strokeWidth={0.8} />
      {/* Black half of arrow (north) */}
      <polygon points={`0,${-hs + 2} ${-4},${3} 0,${0}`} fill="#1a1a1a" />
      {/* White half of arrow (south) */}
      <polygon points={`0,${-hs + 2} 4,${3} 0,${0}`} fill="white" stroke="#1a1a1a" strokeWidth={0.5} />
      {/* South stub */}
      <polygon points={`0,${hs - 2} -4,${-3} 0,${0} 4,${-3}`} fill="white" stroke="#1a1a1a" strokeWidth={0.5} />
      <text x={0} y={-hs - 3} textAnchor="middle" fill="#1a1a1a" fontSize="6.5" fontWeight="700"
        fontFamily="Arial, sans-serif">N</text>
    </g>
  );
}

function FurnitureSymbol({ room, px, py }: {
  room: LayoutRoom;
  px: (v: number) => number;
  py: (v: number) => number;
}) {
  const rx = px(room.x) + 5;
  const ry = py(room.y) + 5;
  const rw = (px(room.x + room.width)  - px(room.x))  - 10;
  const rh = (py(room.y + room.height) - py(room.y))   - 10;
  if (rw < 14 || rh < 14) return null;
  switch (room.type) {
    case "master_bedroom":
    case "bedroom":        return <BedSymbol     x={rx} y={ry} w={rw} h={rh} />;
    case "family_room":
    case "living_room":    return <SofaSymbol    x={rx} y={ry} w={rw} h={rh} />;
    case "dining_room":    return <DiningSymbol  cx={rx + rw / 2} cy={ry + rh / 2} w={rw} h={rh} />;
    case "kitchen":        return <KitchenSymbol x={rx} y={ry} w={rw} h={rh} />;
    case "bathroom":
    case "ensuite_bath":   return <BathSymbol    x={rx} y={ry} w={rw} h={rh} />;
    case "parking":
    case "garage":         return <CarSymbol     x={rx} y={ry} w={rw} h={rh} />;
    default:               return null;
  }
}

// ─── Single-floor plan renderer — professional architectural style ────────────

function FloorPlan({ floor, spatialJson, ox, oy, planW, planH, showDoors, editRooms, selectedIdx, onRoomPointerDown }: {
  floor: number;
  spatialJson: SpatialJson;
  ox: number; oy: number;
  planW: number; planH: number;
  showDoors?: boolean;
  editRooms?: LayoutRoom[] | null;
  selectedIdx?: number | null;
  onRoomPointerDown?: (e: React.PointerEvent, globalIdx: number) => void;
}) {
  const { plot, walls, doors, windows, setbacks } = spatialJson;
  const bz = spatialJson.buildableZone;
  const rooms = editRooms ?? spatialJson.rooms;

  const scX = planW / plot.width;
  const scY = planH / plot.depth;
  const px  = (v: number) => ox + v * scX;
  const py  = (v: number) => oy + v * scY;
  const sw  = (v: number) => v * scX;
  const sh  = (v: number) => v * scY;

  const WALL_EXT = Math.max(4, 0.24 * scX);
  const WALL_INT = Math.max(1.5, 0.11 * scX);
  const isUpper  = floor > 1;

  const floorRooms = rooms.filter((r) => r.floor === floor);
  const floorWins  = (windows ?? []).filter((w) => w.floor === floor);
  const floorLabel = floor === 1 ? "GROUND FLOOR PLAN (G)" : `FIRST FLOOR PLAN (${floor - 1})`;

  const ftPlotW = Math.round(plot.width  / 0.3048);
  const ftPlotD = Math.round(plot.depth  / 0.3048);

  return (
    <g>
      {/* ── Floor label bar ── */}
      <rect x={ox} y={oy - 20} width={sw(plot.width)} height={18} fill="#1a1a1a" />
      <text x={ox + sw(plot.width) / 2} y={oy - 6} textAnchor="middle"
        fill="#ffffff" fontSize="8.5" fontFamily="Arial, sans-serif" fontWeight="bold" letterSpacing="1.5">
        {floorLabel}
      </text>

      {/* ── White drawing paper ── */}
      <rect x={ox - 1} y={oy - 1} width={sw(plot.width) + 2} height={sh(plot.depth) + 2}
        fill="#ffffff" />

      {/* ── Plot exterior — deep garden green ── */}
      <rect x={ox} y={oy} width={sw(plot.width)} height={sh(plot.depth)}
        fill="#4a7c3f" />

      {/* ── Side garden strips ── */}
      <rect x={ox} y={oy} width={sw(setbacks.side_left)} height={sh(plot.depth)}
        fill="#5a9147" />
      <rect x={px(plot.width - setbacks.side_right)} y={oy}
        width={sw(setbacks.side_right)} height={sh(plot.depth)}
        fill="#5a9147" />

      {/* ── Front setback / forecourt ── */}
      <rect x={px(setbacks.side_left)} y={oy}
        width={sw(plot.width - setbacks.side_left - setbacks.side_right)}
        height={sh(setbacks.front)}
        fill="#6aad52" />

      {/* ── Rear garden ── */}
      <rect x={px(setbacks.side_left)} y={py(plot.depth - setbacks.rear)}
        width={sw(plot.width - setbacks.side_left - setbacks.side_right)}
        height={sh(setbacks.rear)}
        fill="#5a9147" />

      {/* ── Building footprint — white ── */}
      <rect x={px(bz.x)} y={py(bz.y)} width={sw(bz.width)} height={sh(bz.height)}
        fill="#fafaf8" />

      {/* ── Room zone fills ── */}
      {floorRooms.filter((r) => r.zone !== "stair" && r.zone !== "corridor").map((r, i) => {
        const zs = ZONE_STYLE[r.zone] ?? ZONE_STYLE.public;
        const gi = rooms.indexOf(r);
        const isSel = selectedIdx === gi;
        return (
          <motion.rect key={`rf-${floor}-${i}`}
            x={px(r.x)} y={py(r.y)} width={sw(r.width)} height={sh(r.height)}
            fill={zs.fill} fillOpacity={isSel ? Math.min(zs.fillOpacity * 1.6, 0.9) : zs.fillOpacity}
            style={{ cursor: onRoomPointerDown ? "move" : "default" }}
            onPointerDown={onRoomPointerDown ? (e) => { e.stopPropagation(); onRoomPointerDown(e, gi); } : undefined}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            transition={{ delay: i * 0.025, duration: 0.28 }} />
        );
      })}

      {/* ── Corridor — hatched fill with dashed centre path ── */}
      <defs>
        <pattern id={`hatch-${floor}`} patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="7" stroke="#c8c8c8" strokeWidth="1.2" />
        </pattern>
      </defs>
      {floorRooms.filter((r) => r.zone === "corridor").map((r, i) => {
        const gi = rooms.indexOf(r);
        return (
          <g key={`cor-${i}`}
            style={{ cursor: onRoomPointerDown ? "move" : "default" }}
            onPointerDown={onRoomPointerDown ? (e) => { e.stopPropagation(); onRoomPointerDown(e, gi); } : undefined}>
            <rect x={px(r.x)} y={py(r.y)} width={sw(r.width)} height={sh(r.height)}
              fill={`url(#hatch-${floor})`} fillOpacity={0.85} />
            <rect x={px(r.x)} y={py(r.y)} width={sw(r.width)} height={sh(r.height)}
              fill="#e0e0e0" fillOpacity={0.30} />
            <line x1={px(r.x + r.width * 0.06)} y1={py(r.y + r.height / 2)}
              x2={px(r.x + r.width * 0.94)}   y2={py(r.y + r.height / 2)}
              stroke="#666" strokeWidth={0.9} strokeDasharray="5 3" />
            {sw(r.width) > 52 && (
              <text x={px(r.x) + sw(r.width) / 2} y={py(r.y) + sh(r.height) / 2 + 3.5}
                textAnchor="middle" fill="#444" fontSize="5.5" fontFamily="Arial, sans-serif" fontWeight="600" letterSpacing="1">
                CIRCULATION
              </text>
            )}
          </g>
        );
      })}

      {/* ── Staircase ── */}
      {floorRooms.filter((r) => r.zone === "stair").map((r, i) => (
        <StairBlock key={`st-${i}`}
          x={px(r.x)} y={py(r.y)} w={sw(r.width)} h={sh(r.height)} isUpper={isUpper} />
      ))}

      {/* ── Furniture ── */}
      {floorRooms.map((r, i) => (
        <FurnitureSymbol key={`fu-${floor}-${i}`} room={r} px={px} py={py} />
      ))}

      {/* ── Internal walls — from engine (GF) or room outlines (upper) ── */}
      {isUpper
        ? floorRooms.map((r, i) => (
            <rect key={`ub-${i}`}
              x={px(r.x)} y={py(r.y)} width={sw(r.width)} height={sh(r.height)}
              fill="none" stroke="#1a1a1a" strokeWidth={WALL_INT} />
          ))
        : (walls ?? []).map((w, i) => {
            const isH = Math.abs(w.y1 - w.y2) < 0.01;
            const th  = w.type === "external" ? WALL_EXT : WALL_INT;
            return isH ? (
              <rect key={`w-${i}`}
                x={px(Math.min(w.x1, w.x2))} y={py(w.y1) - th / 2}
                width={sw(Math.abs(w.x2 - w.x1))} height={th}
                fill="#1a1a1a" />
            ) : (
              <rect key={`w-${i}`}
                x={px(w.x1) - th / 2} y={py(Math.min(w.y1, w.y2))}
                width={th} height={sh(Math.abs(w.y2 - w.y1))}
                fill="#1a1a1a" />
            );
          })
      }

      {/* ── External perimeter wall — thick black ── */}
      <rect x={px(bz.x)} y={py(bz.y)} width={sw(bz.width)} height={sh(bz.height)}
        fill="none" stroke="#1a1a1a" strokeWidth={WALL_EXT} />

      {/* ── Selected room highlight ── */}
      {selectedIdx != null && (() => {
        const idx = selectedIdx;
        const sr = rooms[idx];
        if (!sr || sr.floor !== floor) return null;
        return (
          <rect
            x={px(sr.x) - 2} y={py(sr.y) - 2}
            width={sw(sr.width) + 4} height={sh(sr.height) + 4}
            fill="none" stroke="#f59e0b" strokeWidth={2.5} strokeDasharray="6 3"
            pointerEvents="none" />
        );
      })()}

      {/* ── Door arcs — black ── */}
      {(showDoors !== false ? (doors ?? []) : []).map((d, i) => {
        const dw = sw(d.width);
        const dx = px(d.cx); const dy = py(d.cy);
        let pathD = "";
        switch (d.wall) {
          case "N": pathD = `M${dx-dw/2},${dy} L${dx+dw/2},${dy} A${dw},${dw} 0 0,0 ${dx-dw/2},${dy+dw}`; break;
          case "S": pathD = `M${dx-dw/2},${dy} L${dx+dw/2},${dy} A${dw},${dw} 0 0,1 ${dx-dw/2},${dy-dw}`; break;
          case "W": pathD = `M${dx},${dy-dw/2} L${dx},${dy+dw/2} A${dw},${dw} 0 0,1 ${dx+dw},${dy-dw/2}`; break;
          case "E": pathD = `M${dx},${dy-dw/2} L${dx},${dy+dw/2} A${dw},${dw} 0 0,0 ${dx-dw},${dy-dw/2}`; break;
        }
        return <path key={`d-${i}`} d={pathD}
          fill="#1a1a1a" fillOpacity={0.05} stroke="#1a1a1a" strokeWidth={0.7} />;
      })}

      {/* ── Windows — blue ticks on wall ── */}
      {floorWins.map((win, i) => (
        <line key={`win-${i}`}
          x1={px(win.x1)} y1={py(win.y1)} x2={px(win.x2)} y2={py(win.y2)}
          stroke="#1565c0" strokeWidth={3.5} strokeLinecap="butt" />
      ))}

      {/* ── Room labels — name + feet dims + m² area ── */}
      {floorRooms.filter((r) => r.zone !== "stair").map((r, i) => {
        const rw = sw(r.width); const rh = sh(r.height);
        if (rw < 25 || rh < 15) return null;
        const cx   = px(r.x) + rw / 2;
        const cy   = py(r.y) + rh / 2;
        const fs   = Math.max(5.5, Math.min(8.5, rw / 8));
        const fsS  = Math.max(4.5, fs - 1.5);
        const ftW  = Math.round(r.width  / 0.3048);
        const ftH  = Math.round(r.height / 0.3048);
        const areaM2 = (r.width * r.height).toFixed(1);
        // how many lines can we fit?
        const hasArea = rh > 32 && rw > 36;
        const hasDims = rh > 22;
        const nameY   = hasArea ? cy - fs - 0.5 : hasDims ? cy - 2 : cy + 2;
        return (
          <g key={`rl-${floor}-${i}`}>
            <text x={cx} y={nameY} textAnchor="middle"
              fill="#1a1a1a" fontSize={fs} fontFamily="Arial, sans-serif" fontWeight="700">
              {r.name.toUpperCase()}
            </text>
            {hasDims && (
              <text x={cx} y={nameY + fs + 1.5} textAnchor="middle"
                fill="#555555" fontSize={fsS} fontFamily="Arial, sans-serif">
                {ftW}&#39; × {ftH}&#39;
              </text>
            )}
            {hasArea && (
              <text x={cx} y={nameY + fs + 1.5 + fsS + 1.5} textAnchor="middle"
                fill="#888888" fontSize={Math.max(4, fsS - 1)} fontFamily="Arial, sans-serif" fontStyle="italic">
                {areaM2} m&#178;
              </text>
            )}
          </g>
        );
      })}

      {/* ── Plot boundary ── */}
      <rect x={ox} y={oy} width={sw(plot.width)} height={sh(plot.depth)}
        fill="none" stroke="#1a1a1a" strokeWidth={1.5} />

      {/* ── Setback dashed lines ── */}
      <line x1={ox} y1={oy + sh(setbacks.front)}
        x2={ox + sw(plot.width)} y2={oy + sh(setbacks.front)}
        stroke="#333" strokeWidth={0.5} strokeDasharray="5 3" opacity={0.45} />
      <line x1={ox} y1={py(plot.depth - setbacks.rear)}
        x2={ox + sw(plot.width)} y2={py(plot.depth - setbacks.rear)}
        stroke="#333" strokeWidth={0.5} strokeDasharray="5 3" opacity={0.45} />

      {/* ── Setback dimension labels ── */}
      <text x={ox + 3} y={oy + sh(setbacks.front) - 2}
        fill="#333" fontSize="5" fontFamily="Arial, sans-serif" opacity={0.65}>
        FRONT {Math.round(setbacks.front / 0.3048 * 12 / 12)}&#39;
      </text>
      <text x={ox + 3} y={py(plot.depth - setbacks.rear) - 2}
        fill="#333" fontSize="5" fontFamily="Arial, sans-serif" opacity={0.65}>
        REAR {Math.round(setbacks.rear / 0.3048 * 12 / 12)}&#39;
      </text>

      {/* ── Bottom dimension line (width) ── */}
      <line x1={ox} y1={oy + sh(plot.depth) + 8}
        x2={ox + sw(plot.width)} y2={oy + sh(plot.depth) + 8}
        stroke="#222" strokeWidth={0.9} />
      <line x1={ox}               y1={oy + sh(plot.depth) + 5}
        x2={ox}               y2={oy + sh(plot.depth) + 11} stroke="#222" strokeWidth={0.9} />
      <line x1={ox + sw(plot.width)} y1={oy + sh(plot.depth) + 5}
        x2={ox + sw(plot.width)} y2={oy + sh(plot.depth) + 11} stroke="#222" strokeWidth={0.9} />
      <text x={ox + sw(plot.width) / 2} y={oy + sh(plot.depth) + 18}
        textAnchor="middle" fill="#1a1a1a" fontSize="7.5" fontFamily="Arial, sans-serif" fontWeight="600">
        {ftPlotW}&#39;-0&#34; ({plot.width.toFixed(1)}m)
      </text>

      {/* ── Right dimension line (depth) ── */}
      <line x1={ox + sw(plot.width) + 8} y1={oy}
        x2={ox + sw(plot.width) + 8} y2={oy + sh(plot.depth)}
        stroke="#222" strokeWidth={0.9} />
      <line x1={ox + sw(plot.width) + 5} y1={oy}
        x2={ox + sw(plot.width) + 11} y2={oy} stroke="#222" strokeWidth={0.9} />
      <line x1={ox + sw(plot.width) + 5} y1={oy + sh(plot.depth)}
        x2={ox + sw(plot.width) + 11} y2={oy + sh(plot.depth)} stroke="#222" strokeWidth={0.9} />
      <text x={ox + sw(plot.width) + 22} y={oy + sh(plot.depth) / 2}
        textAnchor="middle" fill="#1a1a1a" fontSize="7.5" fontFamily="Arial, sans-serif" fontWeight="600"
        transform={`rotate(90 ${ox + sw(plot.width) + 22} ${oy + sh(plot.depth) / 2})`}>
        {ftPlotD}&#39;-0&#34; ({plot.depth.toFixed(1)}m)
      </text>

      {/* ── Road indicator strip below plan ── */}
      <rect x={ox - 4} y={oy + sh(plot.depth) + 26} width={sw(plot.width) + 8} height={10}
        fill="#9ca3af" />
      {/* Road centre line (dashed yellow) */}
      <line x1={ox} y1={oy + sh(plot.depth) + 31}
        x2={ox + sw(plot.width)} y2={oy + sh(plot.depth) + 31}
        stroke="#fcd34d" strokeWidth={0.9} strokeDasharray="8 5" />
      <text x={ox + sw(plot.width) / 2} y={oy + sh(plot.depth) + 22}
        textAnchor="middle" fill="#555" fontSize="5" fontFamily="Arial, sans-serif" letterSpacing="1">
        NORTH ▲ ROAD FRONTAGE
      </text>

      {/* ── North arrow — outside plot top-right ── */}
      <NorthArrow x={ox + sw(plot.width) + 18} y={oy + 30} size={20} />
    </g>
  );
}

// ─── Blueprint Canvas ─────────────────────────────────────────────────────────

function BlueprintCanvas({ spatialJson, active, error }: {
  spatialJson?: SpatialJson | null;
  active: boolean;
  error?: string | null;
}) {
  // ── Edit state + refs — hooks must come before any early return ─────────────
  const [editRooms, setEditRooms] = useState<LayoutRoom[] | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [editMode, setEditMode] = useState(false);
  const svgRef    = useRef<SVGSVGElement>(null);
  const dragRef   = useRef<{ roomIdx: number; startSvgX: number; startSvgY: number; startRoomX: number; startRoomY: number } | null>(null);
  const scaleRef  = useRef({ scX: 1, scY: 1 });

  useEffect(() => {
    setEditRooms(null);
    setSelectedIdx(null);
    setEditMode(false);
  }, [spatialJson]);

  // ── Event handlers (safe to call even when spatialJson is null) ─────────────
  const getSvgPoint = (e: React.PointerEvent): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const pt  = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const p = pt.matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  };

  const handleRoomPointerDown = (e: React.PointerEvent, roomIdx: number) => {
    if (!editMode || !spatialJson) return;
    e.stopPropagation();
    const pt = getSvgPoint(e);
    if (!pt) return;
    const base = editRooms ?? spatialJson.rooms;
    const room = base[roomIdx];
    if (!room) return;
    setSelectedIdx(roomIdx);
    dragRef.current = { roomIdx, startSvgX: pt.x, startSvgY: pt.y, startRoomX: room.x, startRoomY: room.y };
    (e.target as SVGElement).setPointerCapture(e.pointerId);
  };

  const handleSvgPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || !spatialJson) return;
    const pt = getSvgPoint(e);
    if (!pt) return;
    const { scX, scY } = scaleRef.current;
    const dx = (pt.x - drag.startSvgX) / scX;
    const dy = (pt.y - drag.startSvgY) / scY;
    const bz = spatialJson.buildableZone;
    setEditRooms((prev) => {
      const base = prev ?? [...spatialJson.rooms];
      return base.map((r, i) => {
        if (i !== drag.roomIdx) return r;
        const nx = Math.max(bz.x, Math.min(bz.x + bz.width - r.width,  drag.startRoomX + dx));
        const ny = Math.max(bz.y, Math.min(bz.y + bz.height - r.height, drag.startRoomY + dy));
        return { ...r, x: Math.round(nx * 100) / 100, y: Math.round(ny * 100) / 100 };
      });
    });
  };

  const handleSvgPointerUp = () => { dragRef.current = null; };

  // ── Early returns ────────────────────────────────────────────────────────────
  if (error) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4 border border-dashed border-red-500/30 bg-background/50">
        <AlertTriangle className="w-8 h-8 text-red-400/60" />
        <div className="text-center space-y-1">
          <p className="font-mono text-xs text-red-400">Generation failed</p>
          <p className="font-mono text-[10px] text-muted-foreground/50 max-w-xs">{error}</p>
        </div>
      </div>
    );
  }

  if (!spatialJson?.rooms?.length) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4 bg-background/50">
        <svg viewBox="0 0 200 160" className="w-48 h-36 opacity-10">
          <defs>
            <pattern id="eg" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="hsl(var(--primary))" strokeWidth="0.4" />
            </pattern>
          </defs>
          <rect width="200" height="160" fill="url(#eg)" />
          <rect x="20" y="20" width="160" height="120" fill="none" stroke="hsl(var(--primary))" strokeWidth="1" strokeDasharray="6 3" />
        </svg>
        <div className="text-center space-y-1">
          <p className="font-mono text-xs text-muted-foreground/50">Drafting table ready</p>
          <p className="font-mono text-[10px] text-muted-foreground/30">Describe a plot to generate spatial layout</p>
        </div>
      </div>
    );
  }

  // ── Scale computation ────────────────────────────────────────────────────────
  const { plot } = spatialJson;
  const totalFloors = spatialJson.floors ?? 1;
  const SHOW_BOTH   = totalFloors >= 2;

  const PAD     = 44;
  const SVG_H   = 520;
  const SVG_W   = SHOW_BOTH ? 960 : 620;
  const TITLE_H = 24;
  const BOT_H   = 26;
  const AVAIL_H = SVG_H - PAD - TITLE_H - BOT_H - 10;
  const AVAIL_W = SHOW_BOTH ? (SVG_W / 2 - PAD * 1.4) : (SVG_W - PAD * 2 - 24);

  const aspect = plot.width / plot.depth;
  const planW  = Math.min(AVAIL_W, AVAIL_H * aspect);
  const planH  = planW / aspect;

  const GF_OX = PAD + (AVAIL_W - planW) / 2;
  const GF_OY = PAD + TITLE_H;
  const F1_OX = SHOW_BOTH ? SVG_W / 2 + PAD * 0.4 + (AVAIL_W - planW) / 2 : GF_OX;
  const F1_OY = GF_OY;

  scaleRef.current = { scX: planW / plot.width, scY: planH / plot.depth };

  const selectedName = selectedIdx != null ? (editRooms ?? spatialJson.rooms)[selectedIdx]?.name : null;

  return (
    <div className="relative w-full h-full flex flex-col overflow-hidden">

      {/* ── Edit mode toolbar overlay ── */}
      <div className="absolute top-10 right-2 z-10 flex flex-col gap-1.5 pointer-events-auto">
        <button
          onClick={() => { setEditMode((m) => !m); if (editMode) setSelectedIdx(null); }}
          title={editMode ? "Exit edit mode" : "Enter edit mode to drag rooms"}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-widest border transition-colors backdrop-blur-sm shadow-sm ${
            editMode
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-white/90 border-border/60 text-muted-foreground hover:text-foreground"
          }`}>
          {editMode ? <MousePointer className="w-2.5 h-2.5" /> : <Pencil className="w-2.5 h-2.5" />}
          {editMode ? "Moving" : "Edit"}
        </button>
        {editRooms && (
          <button
            onClick={() => { setEditRooms(null); setSelectedIdx(null); }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-widest border border-red-400/40 text-red-500/80 hover:text-red-600 bg-white/90 backdrop-blur-sm shadow-sm transition-colors">
            <RotateCcw className="w-2.5 h-2.5" />
            Reset
          </button>
        )}
        {selectedName && editMode && (
          <div className="px-2 py-1 bg-amber-400/90 font-mono text-[8px] font-bold text-black truncate max-w-[80px] shadow-sm">
            {selectedName}
          </div>
        )}
      </div>

      <div className="flex-1 relative overflow-hidden">
        <svg ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="absolute inset-0 w-full h-full"
          style={{ cursor: editMode ? "default" : "default" }}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerLeave={handleSvgPointerUp}>
          <defs>
            <pattern id="fp-grid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#c8c8c8" strokeWidth="0.25" opacity="0.5" />
            </pattern>
          </defs>

          {/* Light drawing-table background */}
          <rect width={SVG_W} height={SVG_H} fill="#f0ede8" />
          <rect width={SVG_W} height={SVG_H} fill="url(#fp-grid)" />

          {/* Title block — top bar */}
          <rect x={0} y={0} width={SVG_W} height={28} fill="#1a1a1a" />
          <text x={SVG_W / 2} y={11} textAnchor="middle"
            fill="#ffffff" fontSize="9" fontFamily="Arial, sans-serif" fontWeight="bold" letterSpacing="2">
            {`${Math.round(plot.width / 0.3048)}'×${Math.round(plot.depth / 0.3048)}' ${(plot.facing ?? "NORTH").toUpperCase()}-FACING ${(spatialJson.building_type ?? "RESIDENTIAL").toUpperCase()}`}
          </text>
          <text x={SVG_W / 2} y={22} textAnchor="middle"
            fill="#aaaaaa" fontSize="7" fontFamily="Arial, sans-serif" letterSpacing="1">
            {`${(plot.city ?? "").toUpperCase()} · G+${totalFloors - 1} · PLOT ${plot.width.toFixed(1)}m × ${plot.depth.toFixed(1)}m · ${plot.area ?? Math.round(plot.width * plot.depth)}m²`}
          </text>

          {/* Ground floor */}
          <FloorPlan floor={1} spatialJson={spatialJson}
            ox={GF_OX} oy={GF_OY} planW={planW} planH={planH} showDoors
            editRooms={editRooms} selectedIdx={selectedIdx}
            onRoomPointerDown={editMode ? handleRoomPointerDown : undefined} />

          {/* Upper floor (if multi-floor) */}
          {SHOW_BOTH && (
            <FloorPlan floor={2} spatialJson={spatialJson}
              ox={F1_OX} oy={F1_OY} planW={planW} planH={planH} showDoors={false}
              editRooms={editRooms} selectedIdx={selectedIdx}
              onRoomPointerDown={editMode ? handleRoomPointerDown : undefined} />
          )}

          {/* North compass — professional style */}
          <g transform={`translate(${SVG_W - 34}, ${GF_OY + 18})`}>
            <circle r="16" fill="#ffffff" stroke="#1a1a1a" strokeWidth="1" />
            <polygon points="0,-13 -4,0 0,-5 4,0" fill="#1a1a1a" />
            <polygon points="0,13 -4,0 0,5 4,0"  fill="#cccccc" />
            <text textAnchor="middle" y={-18} fill="#1a1a1a" fontSize="9"
              fontFamily="Arial, sans-serif" fontWeight="bold">N</text>
          </g>

          {/* Adjacency badge */}
          {(spatialJson.adjacencyGraph?.length ?? 0) > 0 && (
            <text x={SVG_W - 6} y={SVG_H - 4} textAnchor="end"
              fill="#666" fontSize="6.5" fontFamily="Arial, sans-serif">
              {spatialJson.adjacencyGraph.length} adjacencies · {(spatialJson.windows ?? []).length} windows
            </text>
          )}

          {/* Scanning pulse */}
          {active && (
            <motion.rect x={0} y={0} width={SVG_W} height={SVG_H}
              fill="none" stroke="#1a1a1a" strokeWidth={2} opacity={0.08}
              animate={{ opacity: [0.02, 0.12, 0.02] }}
              transition={{ duration: 1.5, repeat: Infinity }} />
          )}
        </svg>
      </div>

      {/* Legend strip */}
      <div className="shrink-0 flex items-center gap-4 px-4 py-1.5 border-t border-border bg-card/80">
        <span className="font-mono text-[8px] text-muted-foreground/60 uppercase tracking-widest">Legend</span>
        {([
          { c: "#1a1a1a", label: "WALL"    },
          { c: "#1565c0", label: "WINDOW"  },
          { c: "#e8e8e8", label: "STAIR", border: "#424242" },
          { c: "#fff8e1", label: "PUBLIC",  border: "#bbb" },
          { c: "#e3f2fd", label: "PRIVATE", border: "#bbb" },
          { c: "#e0f2f1", label: "SERVICE", border: "#bbb" },
          { c: "#5a9147", label: "GARDEN"  },
        ] as Array<{ c: string; label: string; op?: number; border?: string }>).map(({ c, label, op = 1, border }) => (
          <div key={label} className="flex items-center gap-1.5">
            <div className="w-4 h-2 rounded-sm border"
              style={{ background: c, opacity: op, borderColor: border ?? c }} />
            <span className="font-mono text-[7px] text-muted-foreground/55">{label}</span>
          </div>
        ))}
        <div className="flex-1" />
        <span className="font-mono text-[8px] text-primary/40">
          {plot.width.toFixed(1)}m × {plot.depth.toFixed(1)}m · {totalFloors > 1 ? `G+${totalFloors - 1}` : "GROUND"} · SPATIAL ENGINE v6
        </span>
      </div>
    </div>
  );
}

// ─── Radial gauge ─────────────────────────────────────────────────────────────

function RadialGauge({ value, max, label, unit = "", decimals = 0 }: {
  value: number; max: number; label: string; unit?: string; decimals?: number;
}) {
  const pct  = Math.min(value / max, 1);
  const r    = 28; const circ = 2 * Math.PI * r;
  const offset = circ - pct * circ * 0.75;
  const ok     = pct < 0.92;
  const display = decimals > 0 ? value.toFixed(decimals) : Math.round(value);
  return (
    <div className="flex flex-col items-center gap-1">
      <svg width="72" height="64" viewBox="0 0 72 64">
        <circle cx="36" cy="42" r={r} fill="none" stroke="hsl(var(--border))" strokeWidth="4"
          strokeDasharray={`${circ * 0.75} ${circ * 0.25}`} strokeDashoffset={circ * 0.125}
          transform="rotate(135 36 42)" strokeLinecap="round" />
        <motion.circle cx="36" cy="42" r={r} fill="none"
          stroke={ok ? "hsl(var(--primary))" : "#ef4444"} strokeWidth="4"
          strokeDasharray={`${circ * 0.75} ${circ * 0.25}`}
          initial={{ strokeDashoffset: circ }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1, ease: "easeOut" }}
          transform="rotate(135 36 42)" strokeLinecap="round" />
        <text x="36" y="45" textAnchor="middle" fill="hsl(var(--foreground))" fontSize="11"
          fontFamily="Space Mono, monospace" fontWeight="bold">{display}{unit}</text>
      </svg>
      <span className="font-mono text-[9px] text-muted-foreground uppercase tracking-widest">{label}</span>
      <span className="font-mono text-[9px] text-muted-foreground/50">max {max}{unit}</span>
    </div>
  );
}

function SetbackBar({ label, value, required }: { label: string; value: number; required: number }) {
  const pass = value >= required;
  const pct  = Math.min((value / (required * 2.2)) * 100, 100);
  return (
    <div className="space-y-1">
      <div className="flex justify-between font-mono text-[10px]">
        <span className="text-muted-foreground">{label}</span>
        <span className={pass ? "text-green-400" : "text-red-400"}>
          {value}m <span className="text-muted-foreground/40">(min {required}m)</span>
        </span>
      </div>
      <div className="w-full h-1 bg-background border border-border/50">
        <motion.div className={`h-full ${pass ? "bg-primary" : "bg-red-500"}`}
          initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8, delay: 0.2 }} />
      </div>
    </div>
  );
}

function CheckRow({ check }: { check: ComplianceCheck }) {
  const color = check.status === "pass" ? "text-green-400" : check.status === "warn" ? "text-amber-400" : "text-red-400";
  const icon  = check.status === "pass" ? "✓" : check.status === "warn" ? "⚠" : "✗";
  return (
    <div className="flex items-center justify-between font-mono text-[10px]">
      <span className={`${color} mr-1.5 shrink-0`}>{icon}</span>
      <span className="text-muted-foreground flex-1">{check.rule}</span>
      <span className={color}>{String(check.value)}</span>
    </div>
  );
}

// ─── Workspace main ───────────────────────────────────────────────────────────

const VASTU_CHECKS = [
  { label: "Main Entrance (North / Shubh)",      icon: "✓", roomType: "porch",          dir: "North"      },
  { label: "Kitchen in South-East (Agni Kon)",   icon: "✓", roomType: "kitchen",        dir: "South-East" },
  { label: "Puja Room in North-East (Ishaan)",   icon: "✓", roomType: "puja_room",      dir: "North-East" },
  { label: "Master Bedroom South-West",          icon: "✓", roomType: "master_bedroom", dir: "South-West" },
  { label: "Circulation Hallway Generated",      icon: "✓", roomType: "corridor",       dir: "Central"    },
];

type ActiveGen = {
  id?: number | null;
  spatialJson?: Record<string, unknown> | null;
  complianceReport?: Record<string, unknown> | null;
  prompt?: string; city?: string | null;
} | null;

export default function Workspace() {
  const [prompt, setPrompt]       = useState("");
  const [activeGen, setActiveGen] = useState<ActiveGen>(null);
  const [genError, setGenError]   = useState<string | null>(null);
  const [viewMode, setViewMode]   = useState<"plan" | "3d">("plan");
  const queryClient = useQueryClient();
  const generateMutation = useGenerateArchitecture();
  const { data: history } = useListGenerations({ query: { queryKey: getListGenerationsQueryKey() } });
  const isRunning = generateMutation.isPending;

  // T005: refinement mode — when we have an active generation, new prompts refine it
  const isRefinementMode = !!activeGen?.id;

  const handleGenerate = () => {
    if (!prompt.trim()) return;
    setGenError(null);
    generateMutation.mutate(
      {
        data: {
          prompt,
          ...(isRefinementMode ? { previousGenerationId: activeGen!.id! } : {}),
        },
      },
      {
        onSuccess: (data) => {
          setPrompt("");
          setActiveGen(data as ActiveGen);
          queryClient.invalidateQueries({ queryKey: getListGenerationsQueryKey() });
        },
        onError: (err) => {
          setGenError(err instanceof Error ? err.message : "Generation failed — try again");
        },
      },
    );
  };

  const handleSelectHistory = (gen: ActiveGen) => {
    setActiveGen(gen);
    setGenError(null);
  };

  const spatial    = activeGen?.spatialJson    as SpatialJson       | null | undefined;
  const compliance = activeGen?.complianceReport as ComplianceReport | null | undefined;

  return (
    <Layout>
      <div className="flex-1 flex flex-col h-full overflow-hidden bg-background">

        {/* Prompt bar */}
        <div className="shrink-0 border-b border-border bg-card/80 px-4 py-3 flex flex-col gap-2">
          {/* Refinement mode context strip */}
          <AnimatePresence>
            {isRefinementMode && !isRunning && (
              <motion.div
                initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden">
                <div className="flex items-center gap-2 px-3 py-1.5 bg-primary/10 border border-primary/20 font-mono text-[10px] text-primary">
                  <GitBranch className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    Refining: <span className="text-foreground/70">{activeGen?.prompt ?? "previous layout"}</span>
                  </span>
                  <button
                    onClick={() => { setActiveGen(null); setGenError(null); setViewMode("plan"); }}
                    className="ml-auto shrink-0 text-primary/60 hover:text-primary transition-colors uppercase tracking-widest">
                    New
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex gap-2 items-center">
            <div className="flex-1 flex items-center gap-2 bg-background border border-border px-4 py-2.5">
              <span className="font-mono text-xs text-primary shrink-0">›</span>
              <input type="text" value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleGenerate()}
                placeholder={isRefinementMode
                  ? "Refine: 'add balcony', 'change to 4BHK', 'make it east-facing'…"
                  : "E.g. '30×40 north-facing 3BHK in Lucknow G+1' or '45×55 duplex vastu 3BHK Mumbai'"}
                className="flex-1 bg-transparent font-mono text-sm text-foreground focus:outline-none placeholder:text-muted-foreground/40" />
            </div>
            <motion.button onClick={handleGenerate} disabled={isRunning || !prompt.trim()}
              whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
              className="bg-primary text-primary-foreground font-mono font-bold uppercase tracking-widest px-6 py-2.5 flex items-center gap-2 hover:bg-primary/90 transition-colors disabled:opacity-40">
              {isRunning
                ? <Loader2 className="w-4 h-4 animate-spin" />
                : isRefinementMode ? <GitBranch className="w-4 h-4" /> : <Zap className="w-4 h-4" />}
              <span className="hidden sm:inline">
                {isRunning ? (isRefinementMode ? "Refining…" : "Computing…") : isRefinementMode ? "Refine" : "Analyse"}
              </span>
            </motion.button>
            {(activeGen || genError) && !isRefinementMode && (
              <button onClick={() => { setActiveGen(null); setGenError(null); setViewMode("plan"); }}
                className="p-2.5 border border-border text-muted-foreground hover:text-foreground transition-colors">
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* 3-panel */}
        <div className="flex-1 flex overflow-hidden min-h-0">

          {/* LEFT: AI log + history */}
          <div className="w-72 shrink-0 border-r border-border flex flex-col bg-card overflow-hidden">
            <div className="shrink-0 px-4 py-3 border-b border-border bg-background flex items-center gap-2">
              <History className="w-3.5 h-3.5 text-primary" />
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-primary">AI Spatial Engine</span>
            </div>

            <AnimatePresence>
              {isRunning && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden border-b border-border px-4 bg-background/50">
                  <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest pt-3 mb-1">Computation Active</p>
                  <AiComputeLog running={isRunning} />
                  <div className="pb-3" />
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {(!history || history.length === 0) && !isRunning && (
                <div className="text-center py-8 space-y-2">
                  <div className="w-8 h-8 border border-border mx-auto flex items-center justify-center">
                    <Zap className="w-4 h-4 text-muted-foreground/30" />
                  </div>
                  <p className="font-mono text-xs text-muted-foreground/50">No analyses yet</p>
                  <p className="font-mono text-[10px] text-muted-foreground/30">Describe a plot above to start</p>
                </div>
              )}
              {history?.map((gen, i) => {
                const sj = gen.spatialJson as SpatialJson | null;
                const rCount = sj?.rooms?.filter(r => r.zone !== "stair").length ?? 0;
                return (
                  <motion.div key={gen.id}
                    initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
                    onClick={() => handleSelectHistory(gen as typeof activeGen)}
                    className="border border-border bg-background cursor-pointer hover:border-primary transition-all group p-3 space-y-2">
                    <p className="font-sans text-xs text-foreground line-clamp-2 group-hover:text-primary transition-colors">
                      {gen.prompt}
                    </p>
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`px-1.5 py-0.5 border ${gen.status === "completed" ? "text-green-400 bg-green-400/10 border-green-400/20" : "text-muted-foreground border-border"}`}>
                          {gen.status}
                        </span>
                        {gen.city && <span className="text-muted-foreground/60">{gen.city}</span>}
                        {rCount > 0 && <span className="text-muted-foreground/40">{rCount}r</span>}
                      </div>
                      <ChevronRight className="w-3 h-3 text-muted-foreground group-hover:text-primary transition-colors shrink-0" />
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>

          {/* CENTER: Blueprint / 3D */}
          <div className="flex-1 flex flex-col overflow-hidden min-w-0">

            {/* View toggle bar */}
            <div className="shrink-0 border-b border-border bg-card/60 px-4 py-2 flex items-center gap-2">
              <button onClick={() => setViewMode("plan")}
                className={`flex items-center gap-1.5 px-3 py-1.5 font-mono text-[10px] uppercase tracking-widest transition-colors ${viewMode === "plan" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground border border-border"}`}>
                <Map className="w-3 h-3" />
                2D Plan
              </button>
              <button onClick={() => setViewMode("3d")} disabled={!spatial}
                className={`flex items-center gap-1.5 px-3 py-1.5 font-mono text-[10px] uppercase tracking-widest transition-colors disabled:opacity-30 ${viewMode === "3d" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground border border-border"}`}>
                <Box className="w-3 h-3" />
                3D View
              </button>
              {spatial && (
                <span className="ml-auto font-mono text-[9px] text-muted-foreground/40">
                  {spatial.rooms.filter(r => r.zone !== "stair").length} rooms ·{" "}
                  {(spatial.adjacencyGraph?.length ?? 0)} adj ·{" "}
                  {(spatial.windows?.length ?? 0)} windows
                </span>
              )}
            </div>

            <div className="flex-1 relative overflow-hidden">
              {viewMode === "plan" && (
                <BlueprintCanvas spatialJson={spatial} active={isRunning} error={genError} />
              )}
              {viewMode === "3d" && spatial && (
                <ThreeViewer spatialJson={spatial} />
              )}
              {viewMode === "3d" && !spatial && (
                <div className="flex-1 flex items-center justify-center font-mono text-xs text-muted-foreground/40">
                  Generate a layout first
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: Buildability intelligence */}
          <div className="w-80 shrink-0 border-l border-border flex flex-col bg-card overflow-hidden">
            <div className="shrink-0 px-4 py-3 border-b border-border bg-background flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-primary" />
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-primary">Buildability Intelligence</span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">

              {/* Vastu compliance */}
              {spatial && (
                <div className="border border-border bg-background p-4 space-y-3">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-amber-400/80">Vastu Highlights</p>
                  <div className="space-y-2">
                    {VASTU_CHECKS.map((vc) => {
                      const present = spatial.rooms.some(r => r.type === vc.roomType);
                      return (
                        <div key={vc.label} className="flex items-center gap-2 font-mono text-[10px]">
                          <span className={present ? "text-green-400" : "text-red-400/60"}>
                            {present ? "✓" : "✗"}
                          </span>
                          <span className={present ? "text-muted-foreground" : "text-muted-foreground/40"}>
                            {vc.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Compliance score */}
              <div className="border border-border bg-background p-4 space-y-3">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Compliance Score</p>
                {compliance ? (
                  <div className="flex items-center gap-4">
                    <div className="relative shrink-0">
                      <svg width="72" height="72" viewBox="0 0 72 72">
                        <circle cx="36" cy="36" r="28" fill="none" stroke="hsl(var(--border))" strokeWidth="4" />
                        <motion.circle cx="36" cy="36" r="28" fill="none"
                          stroke={compliance.overall_score >= 80 ? "hsl(var(--primary))" : compliance.overall_score >= 60 ? "#f59e0b" : "#ef4444"}
                          strokeWidth="4" strokeLinecap="round"
                          strokeDasharray={`${2 * Math.PI * 28}`}
                          initial={{ strokeDashoffset: 2 * Math.PI * 28 }}
                          animate={{ strokeDashoffset: 2 * Math.PI * 28 * (1 - compliance.overall_score / 100) }}
                          transition={{ duration: 1.2, ease: "easeOut" }}
                          transform="rotate(-90 36 36)" />
                        <text x="36" y="40" textAnchor="middle" fill="hsl(var(--foreground))"
                          fontSize="14" fontFamily="Space Mono, monospace" fontWeight="bold">
                          {compliance.overall_score}%
                        </text>
                      </svg>
                    </div>
                    <div className="space-y-1 text-xs font-mono">
                      <p className={compliance.overall_score >= 80 ? "text-green-400" : compliance.overall_score >= 60 ? "text-amber-400" : "text-red-400"}>
                        {compliance.overall_score >= 90 ? "Excellent" : compliance.overall_score >= 75 ? "Good" : compliance.overall_score >= 60 ? "Marginal" : "Violations"}
                      </p>
                      <p className="text-muted-foreground/60">{compliance.city}</p>
                      <p className="text-muted-foreground/40">{compliance.zoning}</p>
                    </div>
                  </div>
                ) : (
                  <div className="h-14 flex items-center justify-center font-mono text-xs text-muted-foreground/40 border border-dashed border-border">
                    Run analysis to compute
                  </div>
                )}
              </div>

              {/* FAR + metrics */}
              <div className="border border-border bg-background p-4 space-y-3">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">FAR & Coverage</p>
                <div className="flex justify-around">
                  <RadialGauge value={compliance?.far_utilized ?? 0}   max={compliance?.far_limit ?? 2.5}            label="FAR Used"  decimals={2} />
                  <RadialGauge value={compliance?.max_height ?? 0}      max={compliance?.height_limit ?? 15}          label="Height"    unit="m" />
                  <RadialGauge value={compliance?.ground_coverage ?? 0} max={compliance?.ground_coverage_limit ?? 60} label="Coverage"  unit="%" />
                </div>
              </div>

              {/* Setbacks */}
              <div className="border border-border bg-background p-4 space-y-3">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Setback Validation</p>
                {compliance ? (
                  <div className="space-y-2.5">
                    <SetbackBar label="Front" value={compliance.setback_front} required={compliance.setback_front_required} />
                    <SetbackBar label="Side"  value={compliance.setback_side}  required={compliance.setback_side_required} />
                    <SetbackBar label="Rear"  value={compliance.setback_rear}  required={compliance.setback_rear_required} />
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {["Front", "Side", "Rear"].map((l) => (
                      <div key={l} className="space-y-1">
                        <div className="flex justify-between font-mono text-[10px]">
                          <span className="text-muted-foreground">{l}</span>
                          <span className="text-muted-foreground/30">—</span>
                        </div>
                        <div className="w-full h-1 bg-background border border-border/30" />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Rule checks */}
              {compliance?.checks && compliance.checks.length > 0 && (
                <div className="border border-border bg-background p-4 space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Rule Checks</p>
                  <div className="space-y-2">
                    {compliance.checks.map((c, i) => <CheckRow key={i} check={c} />)}
                  </div>
                </div>
              )}

              {/* Room schedule */}
              {spatial?.rooms && (
                <div className="border border-border bg-background p-4 space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Room Schedule</p>
                  <div className="space-y-1.5">
                    {spatial.rooms
                      .filter(r => r.zone !== "stair")
                      .map((r, i) => (
                        <div key={i} className="flex justify-between font-mono text-[10px]">
                          <div className="flex items-center gap-1.5">
                            <div className="w-1.5 h-1.5 rounded-full"
                              style={{ background: ZONE_STYLE[r.zone]?.fill ?? "#f59e0b" }} />
                            <span className="text-muted-foreground">{r.name}</span>
                            {r.floor > 1 && <span className="text-muted-foreground/30">F{r.floor}</span>}
                          </div>
                          <span className="text-primary/70">{r.area}m²</span>
                        </div>
                      ))}
                    <div className="border-t border-border pt-1.5 mt-1.5 flex justify-between font-mono text-[10px]">
                      <span className="text-muted-foreground">Total Built</span>
                      <span className="text-primary font-bold">{spatial.total_built_area}m²</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Plot summary */}
              {spatial && (
                <div className="border border-border bg-background p-4 space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Plot Summary</p>
                  {[
                    { label: "Plot Area",       value: `${spatial.plot.area}m²` },
                    { label: "Floors",          value: `G+${spatial.floors - 1}` },
                    { label: "Building",        value: spatial.building_type },
                    { label: "Orientation",     value: `${spatial.plot.facing}-facing` },
                    { label: "Rooms",           value: `${spatial.rooms.filter(r => r.zone !== "stair").length}` },
                    { label: "Adjacencies",     value: `${spatial.adjacencyGraph?.length ?? 0} edges` },
                    { label: "Windows",         value: `${spatial.windows?.length ?? 0} openings` },
                    { label: "Circulation",     value: `${spatial.circulationNodes?.length ?? 0} nodes` },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex justify-between font-mono text-[10px]">
                      <span className="text-muted-foreground">{label}</span>
                      <span className="text-primary/80 capitalize">{value}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* AI recommendations */}
              {compliance?.recommendations && compliance.recommendations.length > 0 && (
                <div className="border border-border bg-background p-4 space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">AI Recommendations</p>
                  <div className="space-y-2">
                    {compliance.recommendations.map((rec, i) => (
                      <p key={i} className="font-mono text-[10px] text-muted-foreground/70 leading-relaxed border-l border-primary/30 pl-2">{rec}</p>
                    ))}
                  </div>
                </div>
              )}

            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
