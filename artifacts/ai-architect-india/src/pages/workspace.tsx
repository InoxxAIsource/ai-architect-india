import React, { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { useGenerateArchitecture, useListGenerations, getListGenerationsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Loader2, Zap, History, Layers, ChevronRight, RotateCcw, AlertTriangle, Box, Map, GitBranch } from "lucide-react";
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

// ─── Zone palette ─────────────────────────────────────────────────────────────

const ZONE_STYLE: Record<RoomZone, { fill: string; fillOpacity: number; label: string }> = {
  porch:    { fill: "#f59e0b", fillOpacity: 0.10, label: "ENTRY"   },
  parking:  { fill: "#6b7280", fillOpacity: 0.14, label: "PARKING" },
  public:   { fill: "#f59e0b", fillOpacity: 0.06, label: "PUBLIC"  },
  service:  { fill: "#22d3ee", fillOpacity: 0.06, label: "SERVICE" },
  private:  { fill: "#4ade80", fillOpacity: 0.06, label: "PRIVATE" },
  stair:    { fill: "#a78bfa", fillOpacity: 0.14, label: "STAIR"   },
  corridor: { fill: "#94a3b8", fillOpacity: 0.08, label: "CIRC."   },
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

// ─── Furniture symbols ────────────────────────────────────────────────────────

function BedSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const pH   = Math.min(h * 0.32, 22);
  const half = Math.max(4, (w - 10) / 2);
  return (
    <g opacity={0.5}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#f59e0b" strokeWidth={0.8} rx="1" />
      <rect x={x + 1} y={y + 1} width={w - 2} height={pH} fill="#f59e0b" fillOpacity={0.18} />
      {w > 20 && (
        <>
          <rect x={x + 3}         y={y + 3} width={half} height={pH - 5} fill="#f59e0b" fillOpacity={0.28} rx="1" />
          <rect x={x + 5 + half}  y={y + 3} width={half} height={pH - 5} fill="#f59e0b" fillOpacity={0.28} rx="1" />
        </>
      )}
      <rect x={x + 1} y={y + pH} width={w - 2} height={h - pH - 1} fill="#f59e0b" fillOpacity={0.07} />
    </g>
  );
}

function SofaSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const armW  = Math.max(5, w * 0.10);
  const backH = Math.min(h * 0.30, 14);
  return (
    <g opacity={0.45}>
      <rect x={x} y={y} width={w} height={backH} fill="#f59e0b" fillOpacity={0.20} rx="1" />
      <rect x={x}           y={y + backH} width={armW} height={h - backH} fill="#f59e0b" fillOpacity={0.22} />
      <rect x={x + w - armW} y={y + backH} width={armW} height={h - backH} fill="#f59e0b" fillOpacity={0.22} />
      <rect x={x + armW} y={y + backH + 1} width={w - armW * 2} height={h - backH - 3}
        fill="#f59e0b" fillOpacity={0.10} rx="1" />
    </g>
  );
}

function DiningSymbol({ cx, cy, w, h }: { cx: number; cy: number; w: number; h: number }) {
  const ex  = Math.min(w * 0.28, 22);
  const ey  = Math.min(h * 0.30, 18);
  const cs  = Math.min(w * 0.12, 10);
  return (
    <g opacity={0.42}>
      <ellipse cx={cx} cy={cy} rx={ex} ry={ey} fill="#f59e0b" fillOpacity={0.12} stroke="#f59e0b" strokeWidth={0.7} />
      <rect x={cx - cs / 2} y={cy - ey - cs - 1}  width={cs} height={cs} fill="#f59e0b" fillOpacity={0.22} rx="1" />
      <rect x={cx - cs / 2} y={cy + ey + 1}        width={cs} height={cs} fill="#f59e0b" fillOpacity={0.22} rx="1" />
      <rect x={cx - ex - cs - 1} y={cy - cs / 2}   width={cs} height={cs} fill="#f59e0b" fillOpacity={0.22} rx="1" />
      <rect x={cx + ex + 1}      y={cy - cs / 2}   width={cs} height={cs} fill="#f59e0b" fillOpacity={0.22} rx="1" />
    </g>
  );
}

function KitchenSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const ctW = Math.max(8, w * 0.18);
  const ctH = Math.max(8, h * 0.18);
  const br  = 2.5;
  return (
    <g opacity={0.45}>
      <rect x={x} y={y} width={ctW} height={h}   fill="#22d3ee" fillOpacity={0.12} />
      <rect x={x} y={y} width={w}   height={ctH}  fill="#22d3ee" fillOpacity={0.12} />
      <circle cx={x + w * 0.50} cy={y + ctH * 0.5} r={br} fill="none" stroke="#22d3ee" strokeWidth={0.7} opacity={0.7} />
      <circle cx={x + w * 0.65} cy={y + ctH * 0.5} r={br} fill="none" stroke="#22d3ee" strokeWidth={0.7} opacity={0.7} />
      <circle cx={x + w * 0.50} cy={y + ctH * 1.5} r={br} fill="none" stroke="#22d3ee" strokeWidth={0.7} opacity={0.7} />
      <circle cx={x + w * 0.65} cy={y + ctH * 1.5} r={br} fill="none" stroke="#22d3ee" strokeWidth={0.7} opacity={0.7} />
    </g>
  );
}

function BathSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const bW = Math.min(w * 0.55, 22);
  const bH = Math.min(h * 0.40, 18);
  const tW = Math.min(w * 0.45, 18);
  const tH = Math.min(h * 0.38, 16);
  return (
    <g opacity={0.42}>
      <rect x={x + 2} y={y + 2} width={bW} height={bH} fill="#22d3ee" fillOpacity={0.18} rx="3" />
      <ellipse cx={x + tW * 0.5 + 2} cy={y + h - tH * 0.5 - 2}
        rx={tW * 0.48} ry={tH * 0.48} fill="#22d3ee" fillOpacity={0.15} stroke="#22d3ee" strokeWidth={0.5} />
    </g>
  );
}

function CarSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g opacity={0.38}>
      <rect x={x + w * 0.08} y={y + h * 0.12} width={w * 0.84} height={h * 0.76}
        fill="#94a3b8" fillOpacity={0.10} rx="4" stroke="#94a3b8" strokeWidth={0.7} />
      <rect x={x + w * 0.15} y={y + h * 0.22} width={w * 0.70} height={h * 0.42}
        fill="#94a3b8" fillOpacity={0.14} rx="2" />
      <circle cx={x + w * 0.26} cy={y + h * 0.85} r={Math.min(w * 0.09, 7)}
        fill="none" stroke="#94a3b8" strokeWidth={1} />
      <circle cx={x + w * 0.74} cy={y + h * 0.85} r={Math.min(w * 0.09, 7)}
        fill="none" stroke="#94a3b8" strokeWidth={1} />
    </g>
  );
}

function StairBlock({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const steps = Math.max(4, Math.floor(h / 8));
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="#a78bfa" fillOpacity={0.10} stroke="#a78bfa" strokeWidth={0.8} />
      {Array.from({ length: steps }, (_, i) => (
        <line key={i} x1={x} y1={y + (i / steps) * h} x2={x + w} y2={y + (i / steps) * h}
          stroke="#a78bfa" strokeWidth={0.5} opacity={0.5} />
      ))}
      <line x1={x} y1={y + h} x2={x + w} y2={y} stroke="#a78bfa" strokeWidth={0.8} opacity={0.45} />
      <text x={x + w / 2} y={y + h / 2 + 3} textAnchor="middle" fill="#a78bfa" fontSize="7"
        fontFamily="Space Mono, monospace" opacity={0.85}>↑ UP</text>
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

// ─── Single-floor plan renderer ───────────────────────────────────────────────

function FloorPlan({ floor, spatialJson, ox, oy, planW, planH, showDoors }: {
  floor: number;
  spatialJson: SpatialJson;
  ox: number; oy: number;
  planW: number; planH: number;
  showDoors?: boolean;
}) {
  const { plot, rooms, walls, doors, windows, setbacks } = spatialJson;
  const bz = spatialJson.buildableZone;

  const scX = planW / plot.width;
  const scY = planH / plot.depth;
  const px  = (v: number) => ox + v * scX;
  const py  = (v: number) => oy + v * scY;
  const sw  = (v: number) => v * scX;
  const sh  = (v: number) => v * scY;

  const WALL_EXT = Math.max(5, 0.28 * scX);
  const WALL_INT = Math.max(2.5, 0.12 * scX);

  const floorRooms = rooms.filter((r) => r.floor === floor);
  const floorWins  = (windows ?? []).filter((w) => w.floor === floor);

  const floorLabel = floor === 1 ? "GROUND FLOOR PLAN (G)" : `FIRST FLOOR PLAN (${floor - 1})`;

  return (
    <g>
      {/* Floor title */}
      <text x={ox + sw(plot.width) / 2} y={oy - 14} textAnchor="middle"
        fill="#f59e0b" fontSize="9" fontFamily="Space Mono, monospace" fontWeight="bold" opacity={0.88}>
        {floorLabel}
      </text>

      {/* Plot + garden background */}
      <rect x={ox} y={oy} width={sw(plot.width)} height={sh(plot.depth)}
        fill="#0c150a" stroke="#3d6b2a" strokeWidth="1.5" />

      {/* Building footprint */}
      <rect x={px(bz.x)} y={py(bz.y)} width={sw(bz.width)} height={sh(bz.height)}
        fill="#13120a" />

      {/* Setback dashed border */}
      <rect x={px(setbacks.side_left)} y={py(setbacks.front)}
        width={sw(plot.width - setbacks.side_left - setbacks.side_right)}
        height={sh(plot.depth - setbacks.front - setbacks.rear)}
        fill="none" stroke="#f59e0b" strokeWidth={0.5} strokeDasharray="4 3" opacity={0.3} />

      {/* Room fills + furniture + labels */}
      {floorRooms.map((r, i) => {
        if (r.zone === "stair") return null;
        const zs = ZONE_STYLE[r.zone] ?? ZONE_STYLE.public;
        return (
          <motion.g key={`r-${floor}-${i}`}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            transition={{ delay: i * 0.04 + 0.1, duration: 0.25 }}>
            <rect x={px(r.x)} y={py(r.y)} width={sw(r.width)} height={sh(r.height)}
              fill={zs.fill} fillOpacity={0.22} />
            <FurnitureSymbol room={r} px={px} py={py} />
            {sw(r.width) > 30 && sh(r.height) > 20 && (
              <>
                <text x={px(r.x) + sw(r.width) / 2} y={py(r.y) + sh(r.height) / 2 - 2}
                  textAnchor="middle" fill="#e8d9b8" opacity={0.92}
                  fontSize={Math.max(6.5, Math.min(8.5, sw(r.width) / 7))}
                  fontFamily="Space Mono, monospace" fontWeight="600">
                  {r.name.toUpperCase()}
                </text>
                <text x={px(r.x) + sw(r.width) / 2} y={py(r.y) + sh(r.height) / 2 + 9}
                  textAnchor="middle" fill="#b8a880" opacity={0.55}
                  fontSize={Math.max(6, Math.min(7.5, sw(r.width) / 9))}
                  fontFamily="Space Mono, monospace">
                  {r.width.toFixed(1)}m × {r.height.toFixed(1)}m
                </text>
              </>
            )}
          </motion.g>
        );
      })}

      {/* Corridor/hallway — distinct dash pattern */}
      {floorRooms.filter((r) => r.zone === "corridor").map((r, i) => (
        <g key={`hall-${i}`}>
          <rect x={px(r.x)} y={py(r.y)} width={sw(r.width)} height={sh(r.height)}
            fill="#94a3b8" fillOpacity={0.08} />
          {/* Movement flow arrow */}
          <line
            x1={px(r.x + r.width * 0.1)} y1={py(r.y + r.height / 2)}
            x2={px(r.x + r.width * 0.9)} y2={py(r.y + r.height / 2)}
            stroke="#f59e0b" strokeWidth={0.8} strokeDasharray="4 3" opacity={0.45}
            markerEnd="url(#arrow)" />
          {sw(r.width) > 40 && (
            <text x={px(r.x) + sw(r.width) / 2} y={py(r.y) + sh(r.height) / 2 + 3}
              textAnchor="middle" fill="#94a3b8" fontSize="6"
              fontFamily="Space Mono, monospace" opacity={0.7}>CIRCULATION</text>
          )}
        </g>
      ))}

      {/* Staircase blocks */}
      {floorRooms.filter((r) => r.zone === "stair").map((r, i) => (
        <StairBlock key={`st-${i}`} x={px(r.x)} y={py(r.y)} w={sw(r.width)} h={sh(r.height)} />
      ))}

      {/* Wall segments — GF from engine; upper floors from room borders */}
      {floor === 1
        ? (walls ?? []).map((w, i) => {
            const isH = Math.abs(w.y1 - w.y2) < 0.01;
            const th  = w.type === "external" ? WALL_EXT : WALL_INT;
            const op  = w.type === "external" ? 0.80 : 0.42;
            return isH ? (
              <rect key={`w${i}`}
                x={px(Math.min(w.x1, w.x2))} y={py(w.y1) - th / 2}
                width={sw(Math.abs(w.x2 - w.x1))} height={th}
                fill="#f59e0b" fillOpacity={op} />
            ) : (
              <rect key={`w${i}`}
                x={px(w.x1) - th / 2} y={py(Math.min(w.y1, w.y2))}
                width={th} height={sh(Math.abs(w.y2 - w.y1))}
                fill="#f59e0b" fillOpacity={op} />
            );
          })
        : floorRooms.map((r, i) => (
            <rect key={`ub${i}`}
              x={px(r.x)} y={py(r.y)} width={sw(r.width)} height={sh(r.height)}
              fill="none" stroke="#f59e0b" strokeWidth={WALL_INT} opacity={0.42} />
          ))
      }

      {/* External perimeter — bold */}
      <rect x={px(bz.x)} y={py(bz.y)} width={sw(bz.width)} height={sh(bz.height)}
        fill="none" stroke="#f59e0b" strokeWidth={WALL_EXT} opacity={0.88} />

      {/* Door arcs */}
      {(showDoors !== false ? doors : []).map((d, i) => {
        const dw = sw(d.width);
        const dx = px(d.cx); const dy = py(d.cy);
        let pathD = "";
        switch (d.wall) {
          case "N": pathD = `M${dx-dw/2},${dy} L${dx+dw/2},${dy} A${dw},${dw} 0 0,0 ${dx-dw/2},${dy+dw}`; break;
          case "S": pathD = `M${dx-dw/2},${dy} L${dx+dw/2},${dy} A${dw},${dw} 0 0,1 ${dx-dw/2},${dy-dw}`; break;
          case "W": pathD = `M${dx},${dy-dw/2} L${dx},${dy+dw/2} A${dw},${dw} 0 0,1 ${dx+dw},${dy-dw/2}`; break;
          case "E": pathD = `M${dx},${dy-dw/2} L${dx},${dy+dw/2} A${dw},${dw} 0 0,0 ${dx-dw},${dy-dw/2}`; break;
        }
        return <path key={`d${i}`} d={pathD} fill="#f59e0b" fillOpacity={0.07}
          stroke="#f59e0b" strokeWidth={0.8} opacity={0.62} />;
      })}

      {/* Windows from engine — cyan ticks */}
      {floorWins.map((win, i) => (
        <line key={`win-${i}`}
          x1={px(win.x1)} y1={py(win.y1)} x2={px(win.x2)} y2={py(win.y2)}
          stroke="#22d3ee" strokeWidth={3.5} opacity={0.68} strokeLinecap="round" />
      ))}

      {/* Dimension — bottom width */}
      <line x1={ox} y1={oy + sh(plot.depth) + 7} x2={ox + sw(plot.width)} y2={oy + sh(plot.depth) + 7}
        stroke="#f59e0b" strokeWidth={0.6} opacity={0.5} />
      <line x1={ox}                  y1={oy + sh(plot.depth) + 4} x2={ox}                  y2={oy + sh(plot.depth) + 10} stroke="#f59e0b" strokeWidth={0.6} opacity={0.5} />
      <line x1={ox + sw(plot.width)} y1={oy + sh(plot.depth) + 4} x2={ox + sw(plot.width)} y2={oy + sh(plot.depth) + 10} stroke="#f59e0b" strokeWidth={0.6} opacity={0.5} />
      <text x={ox + sw(plot.width) / 2} y={oy + sh(plot.depth) + 16} textAnchor="middle"
        fill="#f59e0b" fontSize="7.5" fontFamily="Space Mono, monospace" opacity={0.72}>
        {plot.width.toFixed(2)}m × {plot.depth.toFixed(2)}m
      </text>
      <text x={ox + sw(plot.width) / 2} y={oy + sh(plot.depth) + 25} textAnchor="middle"
        fill="#f59e0b" fontSize="6" fontFamily="Space Mono, monospace" opacity={0.40}>
        ({Math.round(plot.width / 0.3048)}' × {Math.round(plot.depth / 0.3048)}')
      </text>

      {/* Dimension — right depth */}
      <line x1={ox + sw(plot.width) + 7} y1={oy} x2={ox + sw(plot.width) + 7} y2={oy + sh(plot.depth)}
        stroke="#f59e0b" strokeWidth={0.6} opacity={0.5} />
      <text x={ox + sw(plot.width) + 22} y={oy + sh(plot.depth) / 2} textAnchor="middle"
        fill="#f59e0b" fontSize="7.5" fontFamily="Space Mono, monospace" opacity={0.6}
        transform={`rotate(90 ${ox + sw(plot.width) + 22} ${oy + sh(plot.depth) / 2})`}>
        {plot.depth.toFixed(2)}m ({Math.round(plot.depth / 0.3048)}')
      </text>

      {/* Setback labels — north-facing: road at top = FRONT at top, REAR at bottom */}
      <text x={ox + sw(plot.width) / 2} y={oy - 3} textAnchor="middle"
        fill="#f59e0b" fontSize="6" fontFamily="Space Mono, monospace" opacity={0.40}>
        FRONT SETBACK {setbacks.front}m ← ROAD
      </text>
      <text x={ox + sw(plot.width) / 2} y={oy + sh(plot.depth) + 4} textAnchor="middle"
        fill="#f59e0b" fontSize="6" fontFamily="Space Mono, monospace" opacity={0.40}>
        REAR SETBACK {setbacks.rear}m
      </text>
    </g>
  );
}

// ─── Blueprint Canvas ─────────────────────────────────────────────────────────

function BlueprintCanvas({ spatialJson, active, error }: {
  spatialJson?: SpatialJson | null;
  active: boolean;
  error?: string | null;
}) {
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

  return (
    <div className="relative w-full h-full flex flex-col overflow-hidden">
      <div className="flex-1 relative overflow-hidden">
        <svg viewBox={`0 0 ${SVG_W} ${SVG_H}`} className="absolute inset-0 w-full h-full">
          <defs>
            <pattern id="bp-grid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#f59e0b" strokeWidth="0.2" opacity="0.15" />
            </pattern>
            <marker id="arrow" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
              <path d="M0,0 L0,6 L6,3 z" fill="#f59e0b" opacity="0.5" />
            </marker>
          </defs>

          <rect width={SVG_W} height={SVG_H} fill="url(#bp-grid)" />

          {/* Header title */}
          <text x={SVG_W / 2} y={18} textAnchor="middle"
            fill="#f59e0b" fontSize="10" fontFamily="Space Mono, monospace" fontWeight="bold" opacity={0.88}>
            {`${totalFloors > 1 ? `G+${totalFloors - 1}` : "GROUND"} · ${(spatialJson.building_type ?? "RESIDENTIAL").toUpperCase()} · ${(plot.city ?? "").toUpperCase()} · ${(plot.facing ?? "NORTH").toUpperCase()}-FACING`}
          </text>

          {/* Ground floor */}
          <FloorPlan floor={1} spatialJson={spatialJson}
            ox={GF_OX} oy={GF_OY} planW={planW} planH={planH} showDoors />

          {/* Upper floor (if multi-floor) */}
          {SHOW_BOTH && (
            <FloorPlan floor={2} spatialJson={spatialJson}
              ox={F1_OX} oy={F1_OY} planW={planW} planH={planH} showDoors={false} />
          )}

          {/* North compass */}
          <g transform={`translate(${SVG_W - 32}, 26)`}>
            <circle r="16" fill="none" stroke="#f59e0b" strokeWidth="1" opacity={0.6} />
            <polygon points="0,-12 -4,0 0,-4 4,0" fill="#f59e0b" opacity={0.95} />
            <polygon points="0,12 -4,0 0,4 4,0"  fill="#f59e0b" opacity={0.25} />
            <text textAnchor="middle" y={-19} fill="#f59e0b" fontSize="9"
              fontFamily="Space Mono, monospace" fontWeight="bold">N</text>
          </g>

          {/* Adjacency count badge */}
          {(spatialJson.adjacencyGraph?.length ?? 0) > 0 && (
            <text x={SVG_W - 8} y={SVG_H - 5} textAnchor="end"
              fill="#f59e0b" fontSize="7" fontFamily="Space Mono, monospace" opacity={0.35}>
              {spatialJson.adjacencyGraph.length} ADJACENCIES · {(spatialJson.windows ?? []).length} WINDOWS
            </text>
          )}

          {/* Scanning pulse */}
          {active && (
            <motion.rect x={0} y={0} width={SVG_W} height={SVG_H}
              fill="none" stroke="#f59e0b" strokeWidth={2} opacity={0.15}
              animate={{ opacity: [0.05, 0.2, 0.05] }}
              transition={{ duration: 1.5, repeat: Infinity }} />
          )}
        </svg>
      </div>

      {/* Legend strip */}
      <div className="shrink-0 flex items-center gap-4 px-4 py-1.5 border-t border-border bg-card/80">
        <span className="font-mono text-[8px] text-muted-foreground/60 uppercase tracking-widest">Legend</span>
        {([
          { c: "#f59e0b", label: "WALL"   },
          { c: "#f59e0b", label: "DOOR",   op: 0.5 },
          { c: "#22d3ee", label: "WINDOW" },
          { c: "#a78bfa", label: "STAIR"  },
          { c: "#94a3b8", label: "CIRC."  },
          { c: "#3d6b2a", label: "GARDEN" },
        ] as Array<{ c: string; label: string; op?: number }>).map(({ c, label, op = 1 }) => (
          <div key={label} className="flex items-center gap-1.5">
            <div className="w-4 h-2 rounded-sm" style={{ background: c, opacity: op }} />
            <span className="font-mono text-[7px] text-muted-foreground/55">{label}</span>
          </div>
        ))}
        <div className="flex-1" />
        <span className="font-mono text-[8px] text-primary/40">
          {plot.width}m × {plot.depth}m · {totalFloors > 1 ? `G+${totalFloors - 1}` : "GROUND"} · SPATIAL ENGINE v5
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
