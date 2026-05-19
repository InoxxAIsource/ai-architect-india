import React, { useState, useEffect, useRef } from "react";
import { Layout } from "@/components/layout";
import { useGenerateArchitecture, getListGenerationsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Loader2, Zap, ChevronRight, RotateCcw, Box, Map, GitBranch, MousePointer, Move } from "lucide-react";
import { ThreeViewer } from "@/components/ThreeViewer";
import RequirementsModal, {
  ArchitecturalRequirements,
  parsePromptToRequirements,
  buildPromptFromRequirements,
} from "@/components/RequirementsModal";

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
  floor: number;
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
  hallways?: LayoutRoom[];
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

type ChatMessage =
  | { role: "user"; text: string }
  | { role: "assistant"; status: "done"; genRef: ActiveGen; rooms: number; floors: number; score?: number; city?: string; buildingType?: string }
  | { role: "assistant"; status: "error"; error: string };

// ─── Zone palette — pure architectural white (Maket style) ───────────────────

const ZONE_STYLE: Record<RoomZone, { fill: string; fillOpacity: number; label: string }> = {
  porch:    { fill: "#fffde7", fillOpacity: 1.0, label: "ENTRY"   },
  parking:  { fill: "#eceff1", fillOpacity: 1.0, label: "PARKING" },
  public:   { fill: "#ffffff", fillOpacity: 1.0, label: "PUBLIC"  },
  service:  { fill: "#f3f3f3", fillOpacity: 1.0, label: "SERVICE" },
  private:  { fill: "#fafeff", fillOpacity: 1.0, label: "PRIVATE" },
  stair:    { fill: "#eeeeee", fillOpacity: 1.0, label: "STAIR"   },
  corridor: { fill: "#e3f0fb", fillOpacity: 1.0, label: "CIRC."   },
};

// ─── AI compute log ───────────────────────────────────────────────────────────

const AI_STEPS = [
  { id: "parse",       label: "Parsing site geometry",        color: "#0284c7" },
  { id: "bylaws",      label: "Loading city bylaws",          color: "#d97706" },
  { id: "far",         label: "Evaluating FAR envelope",      color: "#d97706" },
  { id: "setback",     label: "Computing setback zones",      color: "#059669" },
  { id: "adjacency",   label: "Building adjacency graph",     color: "#0284c7" },
  { id: "circulation", label: "Generating circulation paths", color: "#0284c7" },
  { id: "vastu",       label: "Applying vastu constraints",   color: "#d97706" },
  { id: "walls",       label: "Generating wall system",       color: "#059669" },
  { id: "openings",    label: "Placing doors & windows",      color: "#059669" },
  { id: "compliance",  label: "Validating compliance",        color: "#059669" },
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
    <div style={{ paddingTop: 4, paddingBottom: 4 }}>
      {AI_STEPS.slice(0, Math.max(step + 1, 1)).map((st, i) => (
        <motion.div key={st.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.18 }}
          style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
          {i < step
            ? <span style={{ fontSize: 9, color: '#059669', flexShrink: 0 }}>✓</span>
            : i === step && running
              ? <Loader2 style={{ width: 9, height: 9, color: '#d97706', flexShrink: 0 }} className="animate-spin" />
              : <span style={{ fontSize: 9, color: '#d4d4d4', flexShrink: 0 }}>·</span>}
          <span style={{ fontSize: 10, color: i <= step ? st.color : '#d4d4d4' }}>{st.label}</span>
        </motion.div>
      ))}
    </div>
  );
}

// ─── Furniture symbols — dark-on-light architectural style ────────────────────

function BedSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const pH   = Math.min(h * 0.30, 20);
  const half = Math.max(4, (w - 10) / 2);
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="white" stroke="#333" strokeWidth={0.8} />
      <rect x={x} y={y} width={w} height={pH} fill="#e8e8e8" stroke="#333" strokeWidth={0.8} />
      {w > 18 && (
        <>
          <rect x={x + 3}        y={y + 3} width={half} height={pH - 6} fill="white" stroke="#777" strokeWidth={0.5} rx="1" />
          <rect x={x + 5 + half} y={y + 3} width={half} height={pH - 6} fill="white" stroke="#777" strokeWidth={0.5} rx="1" />
        </>
      )}
      <line x1={x + 2} y1={y + pH + (h - pH) * 0.3} x2={x + w - 2} y2={y + pH + (h - pH) * 0.3}
        stroke="#ccc" strokeWidth={0.5} />
    </g>
  );
}

function SofaSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const armW  = Math.max(4, w * 0.10);
  const backH = Math.min(h * 0.28, 13);
  return (
    <g>
      <rect x={x} y={y} width={w} height={backH} fill="#e8e8e8" stroke="#333" strokeWidth={0.7} />
      <rect x={x}            y={y + backH} width={armW} height={h - backH} fill="#e0e0e0" stroke="#333" strokeWidth={0.7} />
      <rect x={x + w - armW} y={y + backH} width={armW} height={h - backH} fill="#e0e0e0" stroke="#333" strokeWidth={0.7} />
      <rect x={x + armW} y={y + backH + 1} width={w - armW * 2} height={h - backH - 2}
        fill="white" stroke="#555" strokeWidth={0.5} rx="1" />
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
  const ctW = Math.max(8, w * 0.22);
  const ctH = Math.max(8, h * 0.22);
  const br  = 2.5;
  return (
    <g>
      <rect x={x} y={y} width={ctW} height={h}  fill="#f0f0f0" stroke="#333" strokeWidth={0.7} />
      <rect x={x} y={y} width={w}   height={ctH} fill="#f0f0f0" stroke="#333" strokeWidth={0.7} />
      {/* Burners */}
      <circle cx={x + w * 0.50} cy={y + ctH * 0.5} r={br}     fill="none" stroke="#555" strokeWidth={0.9} />
      <circle cx={x + w * 0.50} cy={y + ctH * 0.5} r={br / 2} fill="#555" />
      <circle cx={x + w * 0.65} cy={y + ctH * 0.5} r={br}     fill="none" stroke="#555" strokeWidth={0.9} />
      <circle cx={x + w * 0.65} cy={y + ctH * 0.5} r={br / 2} fill="#555" />
      {/* Sink */}
      <rect x={x + ctW * 0.1} y={y + h * 0.55} width={ctW * 0.8} height={h * 0.35}
        fill="white" stroke="#666" strokeWidth={0.5} rx="1" />
    </g>
  );
}

function BathSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const bW = Math.min(w * 0.60, 26);
  const bH = Math.min(h * 0.45, 22);
  const tW = Math.min(w * 0.46, 20);
  const tH = Math.min(h * 0.38, 17);
  return (
    <g>
      {/* Bathtub */}
      <rect x={x + 2} y={y + 2} width={bW} height={bH} fill="white" stroke="#333" strokeWidth={0.7} rx="3" />
      <ellipse cx={x + bW * 0.5 + 2} cy={y + bH * 0.55 + 2} rx={bW * 0.32} ry={bH * 0.28}
        fill="#f5f5f5" stroke="#777" strokeWidth={0.5} />
      {/* Toilet */}
      <ellipse cx={x + tW * 0.5 + 2} cy={y + h - tH * 0.5 - 2}
        rx={tW * 0.46} ry={tH * 0.46} fill="white" stroke="#333" strokeWidth={0.7} />
      <ellipse cx={x + tW * 0.5 + 2} cy={y + h - tH * 0.5 - 2}
        rx={tW * 0.28} ry={tH * 0.28} fill="#f0f0f0" stroke="#888" strokeWidth={0.4} />
    </g>
  );
}

function CarSymbol({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g>
      <rect x={x + w * 0.07} y={y + h * 0.10} width={w * 0.86} height={h * 0.80}
        fill="#f0f0f0" rx="4" stroke="#333" strokeWidth={0.9} />
      <rect x={x + w * 0.15} y={y + h * 0.20} width={w * 0.70} height={h * 0.38}
        fill="#e0e0e0" rx="2" stroke="#666" strokeWidth={0.4} />
      <circle cx={x + w * 0.25} cy={y + h * 0.84} r={Math.min(w * 0.10, 8)}
        fill="#ddd" stroke="#333" strokeWidth={0.8} />
      <circle cx={x + w * 0.75} cy={y + h * 0.84} r={Math.min(w * 0.10, 8)}
        fill="#ddd" stroke="#333" strokeWidth={0.8} />
    </g>
  );
}

function StairBlock({ x, y, w, h, isUpper = false }: { x: number; y: number; w: number; h: number; isUpper?: boolean }) {
  const steps = Math.max(5, Math.floor(h / 6));
  const arrowY = isUpper ? y + h * 0.72 : y + h * 0.28;
  const arrowDir = isUpper ? 1 : -1; // 1 = pointing down, -1 = pointing up
  const ah = Math.max(4, h * 0.12);
  const aw = Math.max(3, w * 0.20);
  return (
    <g>
      {/* Background */}
      <rect x={x} y={y} width={w} height={h} fill="#e9e9e9" />
      {/* Step lines — tapered from one end */}
      {Array.from({ length: steps + 1 }, (_, i) => {
        const t  = i / steps;
        const ly = y + t * h;
        const indent = isUpper ? (1 - t) * w * 0.12 : t * w * 0.12;
        return (
          <line key={i} x1={x + indent} y1={ly} x2={x + w - indent} y2={ly}
            stroke="#424242" strokeWidth={i === 0 || i === steps ? 1.2 : 0.5} opacity={0.85} />
        );
      })}
      {/* Border */}
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#424242" strokeWidth={1.0} />
      {/* Direction arrow */}
      <polygon
        points={`${x + w / 2},${arrowY + arrowDir * ah} ${x + w / 2 - aw / 2},${arrowY} ${x + w / 2 + aw / 2},${arrowY}`}
        fill="#424242" opacity={0.75} />
      <line x1={x + w / 2} y1={arrowY} x2={x + w / 2} y2={isUpper ? y + h * 0.3 : y + h * 0.7}
        stroke="#424242" strokeWidth={0.8} opacity={0.6} />
      {/* Label */}
      <text x={x + w / 2} y={isUpper ? y + h * 0.20 : y + h * 0.88}
        textAnchor="middle" fill="#212121" fontSize="6.5" fontFamily="Arial, sans-serif" fontWeight="bold">
        {isUpper ? "DN" : "UP"}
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

      {/* ── Plot exterior — very light warm gray ── */}
      <rect x={ox} y={oy} width={sw(plot.width)} height={sh(plot.depth)}
        fill="#f2f0ec" />

      {/* ── Setback zones — slightly lighter ── */}
      <rect x={ox} y={oy} width={sw(setbacks.side_left)} height={sh(plot.depth)}
        fill="#ede9e3" />
      <rect x={px(plot.width - setbacks.side_right)} y={oy}
        width={sw(setbacks.side_right)} height={sh(plot.depth)}
        fill="#ede9e3" />
      <rect x={px(setbacks.side_left)} y={oy}
        width={sw(plot.width - setbacks.side_left - setbacks.side_right)}
        height={sh(setbacks.front)}
        fill="#ede9e3" />
      <rect x={px(setbacks.side_left)} y={py(plot.depth - setbacks.rear)}
        width={sw(plot.width - setbacks.side_left - setbacks.side_right)}
        height={sh(setbacks.rear)}
        fill="#ede9e3" />

      {/* ── Building footprint — white ── */}
      <rect x={px(bz.x)} y={py(bz.y)} width={sw(bz.width)} height={sh(bz.height)}
        fill="#ffffff" />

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

      {/* ── Corridor — solid circulation blue with directional path ── */}
      {floorRooms.filter((r) => r.zone === "corridor").map((r, i) => {
        const gi  = rooms.indexOf(r);
        const cxL = px(r.x + r.width * 0.06);
        const cxR = px(r.x + r.width * 0.94);
        const cy  = py(r.y + r.height / 2);
        const cw  = sw(r.width);
        const ch  = sh(r.height);
        const aw  = Math.max(4, cw * 0.025);   // arrowhead width
        const ah  = Math.max(2, ch * 0.25);    // arrowhead height
        const mid = px(r.x) + cw / 2;
        return (
          <g key={`cor-${i}`}
            style={{ cursor: onRoomPointerDown ? "move" : "default" }}
            onPointerDown={onRoomPointerDown ? (e) => { e.stopPropagation(); onRoomPointerDown(e, gi); } : undefined}>
            {/* Blue circulation fill */}
            <rect x={px(r.x)} y={py(r.y)} width={cw} height={ch}
              fill="#dceefb" />
            {/* Dashed centre-line */}
            <line x1={cxL} y1={cy} x2={cxR} y2={cy}
              stroke="#2979c5" strokeWidth={1.0} strokeDasharray="7 4" opacity={0.7} />
            {/* Directional arrowheads (left→right pair) */}
            {cw > 70 && (
              <>
                <polygon points={`${mid - aw * 0.5},${cy - ah * 0.5} ${mid + aw * 0.5},${cy} ${mid - aw * 0.5},${cy + ah * 0.5}`}
                  fill="#2979c5" opacity={0.6} />
                <polygon points={`${mid + cw * 0.18},${cy - ah * 0.5} ${mid + cw * 0.18 + aw},${cy} ${mid + cw * 0.18},${cy + ah * 0.5}`}
                  fill="#2979c5" opacity={0.6} />
                <polygon points={`${mid - cw * 0.18 - aw},${cy} ${mid - cw * 0.18},${cy - ah * 0.5} ${mid - cw * 0.18},${cy + ah * 0.5}`}
                  fill="#2979c5" opacity={0.6} />
              </>
            )}
            {/* Label */}
            {cw > 52 && (
              <text x={px(r.x) + cw / 2} y={py(r.y) + ch / 2 - 4}
                textAnchor="middle" fill="#1565c0" fontSize="5" fontFamily="Arial, sans-serif"
                fontWeight="700" letterSpacing="1.2" opacity={0.8}>
                {floor > 1 ? "LANDING / CORRIDOR" : "CIRCULATION SPINE"}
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

      {/* ── Walls — engine-generated, filtered to this floor ── */}
      {(walls ?? []).filter((w) => w.floor === floor).map((w, i) => {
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
      })}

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

      {/* ── Door arcs — dashed architectural style ── */}
      {(showDoors !== false ? (doors ?? []) : []).map((d, i) => {
        const dw = sw(d.width);
        const dx = px(d.cx); const dy = py(d.cy);
        let arcD = ""; let lineD = "";
        switch (d.wall) {
          case "N":
            lineD = `M${dx-dw/2},${dy} L${dx+dw/2},${dy}`;
            arcD  = `M${dx+dw/2},${dy} A${dw},${dw} 0 0,0 ${dx-dw/2},${dy+dw}`;
            break;
          case "S":
            lineD = `M${dx-dw/2},${dy} L${dx+dw/2},${dy}`;
            arcD  = `M${dx+dw/2},${dy} A${dw},${dw} 0 0,1 ${dx-dw/2},${dy-dw}`;
            break;
          case "W":
            lineD = `M${dx},${dy-dw/2} L${dx},${dy+dw/2}`;
            arcD  = `M${dx},${dy+dw/2} A${dw},${dw} 0 0,1 ${dx+dw},${dy-dw/2}`;
            break;
          case "E":
            lineD = `M${dx},${dy-dw/2} L${dx},${dy+dw/2}`;
            arcD  = `M${dx},${dy+dw/2} A${dw},${dw} 0 0,0 ${dx-dw},${dy-dw/2}`;
            break;
        }
        return (
          <g key={`d-${i}`}>
            <path d={lineD} fill="none" stroke="#333" strokeWidth={0.8} />
            <path d={arcD}  fill="none" stroke="#333" strokeWidth={0.6} strokeDasharray="3 2" />
          </g>
        );
      })}

      {/* ── Windows — architectural symbol (white gap + double blue lines) ── */}
      {floorWins.map((win, i) => {
        const x1 = px(win.x1); const y1 = py(win.y1);
        const x2 = px(win.x2); const y2 = py(win.y2);
        const isHoriz = win.wall === "N" || win.wall === "S";
        const gap = WALL_EXT * 0.38 + 1;
        if (isHoriz) {
          return (
            <g key={`win-${i}`}>
              <rect x={Math.min(x1, x2)} y={y1 - WALL_EXT / 2 - 1}
                width={Math.abs(x2 - x1)} height={WALL_EXT + 2} fill="#ffffff" />
              <line x1={x1} y1={y1 - gap} x2={x2} y2={y2 - gap} stroke="#1565c0" strokeWidth={1.1} />
              <line x1={x1} y1={y1 + gap} x2={x2} y2={y2 + gap} stroke="#1565c0" strokeWidth={1.1} />
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#1565c0" strokeWidth={0.5} strokeDasharray="2 2" />
            </g>
          );
        }
        return (
          <g key={`win-${i}`}>
            <rect x={x1 - WALL_EXT / 2 - 1} y={Math.min(y1, y2)}
              width={WALL_EXT + 2} height={Math.abs(y2 - y1)} fill="#ffffff" />
            <line x1={x1 - gap} y1={y1} x2={x2 - gap} y2={y2} stroke="#1565c0" strokeWidth={1.1} />
            <line x1={x1 + gap} y1={y1} x2={x2 + gap} y2={y2} stroke="#1565c0" strokeWidth={1.1} />
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#1565c0" strokeWidth={0.5} strokeDasharray="2 2" />
          </g>
        );
      })}

      {/* ── Room labels — name + feet dims + m² area ── */}
      {floorRooms.filter((r) => r.zone !== "stair").map((r, i) => {
        const rw = sw(r.width); const rh = sh(r.height);
        if (rw < 25 || rh < 15) return null;
        const cx   = px(r.x) + rw / 2;
        const cy   = py(r.y) + rh / 2;
        const fs   = Math.max(5.5, Math.min(8.5, rw / 8.5));
        const fsS  = Math.max(4.5, fs - 1.5);
        const ftW  = Math.round(r.width  / 0.3048);
        const ftH  = Math.round(r.height / 0.3048);
        const areaM2 = (r.width * r.height).toFixed(1);
        const hasArea = rh > 32 && rw > 36;
        const hasDims = rh > 22;
        const nameY   = hasArea ? cy - fs - 0.5 : hasDims ? cy - 2 : cy + 2;
        return (
          <g key={`rl-${floor}-${i}`}>
            <text x={cx} y={nameY} textAnchor="middle"
              fill="#1a1a1a" fontSize={fs} fontFamily="Arial, sans-serif" fontWeight="500">
              {r.name}
            </text>
            {hasDims && (
              <text x={cx} y={nameY + fs + 1.5} textAnchor="middle"
                fill="#888888" fontSize={fsS} fontFamily="Arial, sans-serif">
                {ftW}&#39; × {ftH}&#39;
              </text>
            )}
            {hasArea && (
              <text x={cx} y={nameY + fs + 1.5 + fsS + 1.5} textAnchor="middle"
                fill="#aaaaaa" fontSize={Math.max(4, fsS - 1)} fontFamily="Arial, sans-serif">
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

      {/* ── North arrow — outside plot top-right ── */}
      <NorthArrow x={ox + sw(plot.width) + 18} y={oy + 30} size={20} />
    </g>
  );
}

// ─── Blueprint Canvas ─────────────────────────────────────────────────────────

function BlueprintCanvas({ spatialJson, active, error, editMode = false, onRoomSelect }: {
  spatialJson?: SpatialJson | null;
  active: boolean;
  error?: string | null;
  editMode?: boolean;
  onRoomSelect?: (room: LayoutRoom | null) => void;
}) {
  // ── Edit state + refs — hooks must come before any early return ─────────────
  const [editRooms, setEditRooms] = useState<LayoutRoom[] | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const svgRef    = useRef<SVGSVGElement>(null);
  const dragRef   = useRef<{ roomIdx: number; startSvgX: number; startSvgY: number; startRoomX: number; startRoomY: number } | null>(null);
  const scaleRef  = useRef({ scX: 1, scY: 1 });

  useEffect(() => {
    setEditRooms(null);
    setSelectedIdx(null);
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
    onRoomSelect?.(room);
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
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, background: '#fef2f2', border: '1px dashed #fca5a5' }}>
        <div style={{ textAlign: 'center' }}>
          <p style={{ fontSize: 12, color: '#dc2626', marginBottom: 4 }}>Generation failed</p>
          <p style={{ fontSize: 11, color: '#9ca3af', maxWidth: 280 }}>{error}</p>
        </div>
      </div>
    );
  }

  if (!spatialJson?.rooms?.length) {
    if (active) {
      const GATHER_ITEMS = [
        "Number of floors",
        "Floor plan area",
        "Floor plan shape",
        "Preferred rooms",
        "Additional requirements",
      ];
      return (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 24, background: '#f5f3ef' }}>
          <div style={{ textAlign: 'center', marginBottom: 4 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#1f1f1f', letterSpacing: '0.06em', marginBottom: 4 }}>
              Gathering your input
            </div>
            <div style={{ fontSize: 10, color: '#9ca3af' }}>Analysing brief & generating floor plan…</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: 220 }}>
            {GATHER_ITEMS.map((item, idx) => (
              <div key={item} style={{ display: 'flex', alignItems: 'center', gap: 10,
                animation: `fadeInUp 0.35s ease ${idx * 0.38}s both` }}>
                <div style={{
                  width: 18, height: 18, borderRadius: '50%', flexShrink: 0,
                  background: '#f0ede8', border: '1.5px solid #d4d4d4',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  <div style={{ width: 7, height: 7, borderRadius: '50%', background: '#d97706',
                    animation: `pulse 1.2s ease ${idx * 0.38}s infinite` }} />
                </div>
                <span style={{ fontSize: 11, color: idx < 4 ? '#374151' : '#9ca3af' }}>{item}</span>
                {idx < 4 && (
                  <span style={{ marginLeft: 'auto', fontSize: 10, color: '#16a34a', fontWeight: 600 }}>✓</span>
                )}
              </div>
            ))}
          </div>
          <style>{`
            @keyframes fadeInUp { from { opacity:0; transform:translateY(6px) } to { opacity:1; transform:none } }
            @keyframes pulse { 0%,100% { opacity:1 } 50% { opacity:0.25 } }
          `}</style>
        </div>
      );
    }
    return (
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, background: '#f5f3ef' }}>
        <svg viewBox="0 0 200 160" style={{ width: 160, height: 120, opacity: 0.18 }}>
          <defs>
            <pattern id="eg" width="20" height="20" patternUnits="userSpaceOnUse">
              <circle cx="10" cy="10" r="0.9" fill="#9ca3af" />
            </pattern>
          </defs>
          <rect width="200" height="160" fill="url(#eg)" />
          <rect x="20" y="20" width="160" height="120" fill="none" stroke="#6b7280" strokeWidth="1.2" strokeDasharray="8 4" />
          <text x="100" y="92" textAnchor="middle" fill="#9ca3af" fontSize="9" fontFamily="Arial, sans-serif" letterSpacing="2">DRAFTING TABLE</text>
        </svg>
        <div style={{ textAlign: 'center' }}>
          <p style={{ fontSize: 12, color: '#9ca3af', marginBottom: 4 }}>No layout generated yet</p>
          <p style={{ fontSize: 11, color: '#d4d4d4' }}>Describe a plot in the AI Copilot panel</p>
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
    <div className="relative w-full h-full flex flex-col overflow-hidden" style={{ background: '#f0ede8' }}>

      {/* ── Reset button — only when rooms have been manually moved ── */}
      {editRooms && (
        <div style={{ position: 'absolute', top: 10, right: 10, zIndex: 10 }}>
          <button
            onClick={() => { setEditRooms(null); setSelectedIdx(null); onRoomSelect?.(null); }}
            style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px', fontSize: 10, background: '#ffffff', border: '1px solid #e5e5e5', borderRadius: 4, color: '#6b7280', cursor: 'pointer', boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
            <RotateCcw style={{ width: 10, height: 10 }} />
            Reset layout
          </button>
        </div>
      )}

      {/* ── Canvas top bar — floor selector + controls ── */}
      <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, padding: '7px 14px', borderBottom: '1px solid #e8e5e2', background: '#ffffff' }}>
        <div style={{ display: 'flex', background: '#f5f5f2', borderRadius: 6, padding: 2 }}>
          <button style={{ padding: '4px 12px', borderRadius: 5, border: 'none', background: '#ffffff', fontSize: 11, color: '#1f1f1f', fontWeight: 500, cursor: 'pointer', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>Layout</button>
          <button style={{ padding: '4px 12px', borderRadius: 5, border: 'none', background: 'transparent', fontSize: 11, color: '#9ca3af', cursor: 'pointer' }}>Visualize</button>
        </div>
        <div style={{ width: 1, height: 18, background: '#e5e5e5' }} />
        <select
          style={{ fontSize: 11, color: '#374151', border: '1px solid #e5e5e5', borderRadius: 5, padding: '4px 8px', background: '#ffffff', cursor: 'pointer', outline: 'none' }}
          defaultValue="1">
          {Array.from({ length: totalFloors }, (_, i) => (
            <option key={i} value={i + 1}>{i === 0 ? 'Ground Floor' : `Floor ${i + 1}`}</option>
          ))}
        </select>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 10, color: '#d4d4d4', fontFamily: 'monospace' }}>
          {Math.round(plot.width / 0.3048)}′ × {Math.round(plot.depth / 0.3048)}′ · {(spatialJson.rooms ?? []).filter(r => r.zone !== 'stair').length} rooms
        </span>
      </div>

      <div className="flex-1 relative overflow-hidden">
        <svg ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="absolute inset-0 w-full h-full"
          style={{ cursor: editMode ? "crosshair" : "default" }}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerLeave={handleSvgPointerUp}>
          <defs>
            <pattern id="fp-dots" width="20" height="20" patternUnits="userSpaceOnUse">
              <circle cx="10" cy="10" r="0.9" fill="#c8c4bc" />
            </pattern>
          </defs>

          {/* Warm dot-grid background */}
          <rect width={SVG_W} height={SVG_H} fill="#f5f3ef" />
          <rect width={SVG_W} height={SVG_H} fill="url(#fp-dots)" />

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

      {/* Status strip */}
      <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 12, padding: '5px 16px', borderTop: '1px solid #e8e5e2', background: '#ffffff' }}>
        {([
          { c: "#1a1a1a", label: "Wall"   },
          { c: "#1565c0", label: "Window" },
          { c: "#ececec", label: "Stair",  border: "#aaa" },
          { c: "#f5f5f5", label: "Corridor", border: "#ccc" },
        ] as Array<{ c: string; label: string; border?: string }>).map(({ c, label, border }) => (
          <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <div style={{ width: 12, height: 6, borderRadius: 1, border: `1px solid ${border ?? c}`, background: c, flexShrink: 0 }} />
            <span style={{ fontSize: 9, color: '#9ca3af' }}>{label}</span>
          </div>
        ))}
        <div style={{ flex: 1 }} />
        {selectedName && (
          <span style={{ fontSize: 9, color: '#d97706', fontWeight: 600 }}>{selectedName}</span>
        )}
        <span style={{ fontSize: 9, color: '#d4d4d4', fontFamily: 'monospace' }}>
          {Math.round(plot.width / 0.3048)}′ × {Math.round(plot.depth / 0.3048)}′ · {totalFloors > 1 ? `G+${totalFloors - 1}` : "G"} · {spatialJson.building_type ?? "Residential"}
        </span>
      </div>
    </div>
  );
}


// ─── Tool mode ─────────────────────────────────────────────────────────────────

type ToolMode = "select" | "pan";

// ─── Bottom toolbar ────────────────────────────────────────────────────────────

function BottomToolbar({ tool, setTool, viewMode, setViewMode, hasGeneration }: {
  tool: ToolMode;
  setTool: (t: ToolMode) => void;
  viewMode: "plan" | "3d";
  setViewMode: (v: "plan" | "3d") => void;
  hasGeneration: boolean;
}) {
  const btn = (
    active: boolean,
    onClick: () => void,
    icon: React.ReactNode,
    label: string,
    disabled = false,
  ) => (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      style={{
        display: "flex", alignItems: "center", gap: 5, padding: "5px 11px",
        fontSize: 11, fontWeight: active ? 600 : 400,
        color: active ? "#1f1f1f" : "#9ca3af",
        background: active ? "#f5f5f2" : "transparent",
        border: "none", borderRadius: 6,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.38 : 1, transition: "all 0.12s",
      }}>
      {icon}
      <span>{label}</span>
    </button>
  );
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 2,
      background: "#ffffff", border: "1px solid #e5e5e5",
      borderRadius: 32, padding: "4px 8px",
      boxShadow: "0 2px 12px rgba(0,0,0,0.10)",
    }}>
      {btn(tool === "select", () => setTool("select"), <MousePointer size={13} />, "Select")}
      {btn(tool === "pan",    () => setTool("pan"),    <Move size={13} />,         "Pan")}
      <div style={{ width: 1, height: 18, background: "#e5e5e5", margin: "0 3px" }} />
      {btn(viewMode === "plan", () => setViewMode("plan"), <Map size={13} />,  "2D Plan")}
      {btn(viewMode === "3d",   () => { if (hasGeneration) setViewMode("3d"); },
        <Box size={13} />, "3D View", !hasGeneration)}
    </div>
  );
}

// ─── Inspector helpers ──────────────────────────────────────────────────────────

function InspRow({ label, value, mono = false, accent = false }: {
  label: string; value: string | number; mono?: boolean; accent?: boolean;
}) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", paddingBottom: 6, gap: 8 }}>
      <span style={{ fontSize: 11, color: "#9ca3af", flexShrink: 0 }}>{label}</span>
      <span style={{
        fontSize: 11, color: accent ? "#1f1f1f" : "#6b7280",
        fontWeight: accent ? 600 : 400,
        fontFamily: mono ? "monospace" : "inherit",
        textAlign: "right", wordBreak: "break-word",
      }}>
        {value}
      </span>
    </div>
  );
}

function InspSection({ title }: { title: string }) {
  return (
    <div style={{
      fontSize: 9, fontWeight: 700, letterSpacing: "0.1em",
      textTransform: "uppercase", color: "#d4d4d4",
      marginTop: 16, marginBottom: 8,
      paddingBottom: 4, borderBottom: "1px solid #f5f5f2",
    }}>
      {title}
    </div>
  );
}

// ─── Inspector panel ────────────────────────────────────────────────────────────

const VASTU_MAP: Record<string, string> = {
  kitchen:        "SE corner — Agni Kon ✓",
  master_bedroom: "SW corner — Grihasthi ✓",
  puja_room:      "NE corner — Ishaan ✓",
  living_room:    "NW front — Vayu ✓",
  foyer:          "North entrance ✓",
};

function InspectorPanel({ spatial, compliance, selectedRoom }: {
  spatial: SpatialJson | null | undefined;
  compliance: ComplianceReport | null | undefined;
  selectedRoom: LayoutRoom | null;
}) {
  if (selectedRoom) {
    const ftW  = Math.round(selectedRoom.width  / 0.3048);
    const ftH  = Math.round(selectedRoom.height / 0.3048);
    const area = (selectedRoom.width * selectedRoom.height).toFixed(1);
    const vastu = VASTU_MAP[selectedRoom.type] ?? null;
    return (
      <div style={{ padding: "14px 16px" }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#1f1f1f", marginBottom: 2 }}>
          {selectedRoom.name}
        </div>
        <div style={{ fontSize: 10, color: "#9ca3af", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 14 }}>
          {selectedRoom.zone} · Floor {selectedRoom.floor}
        </div>
        <InspSection title="Dimensions" />
        <InspRow label="Area"  value={`${area} m²`}                            mono accent />
        <InspRow label="Width" value={`${ftW}′ (${selectedRoom.width.toFixed(2)}m)`}  mono />
        <InspRow label="Depth" value={`${ftH}′ (${selectedRoom.height.toFixed(2)}m)`} mono />
        <InspSection title="Properties" />
        <InspRow label="Zone"  value={selectedRoom.zone}                    accent />
        <InspRow label="Type"  value={selectedRoom.type.replace(/_/g, " ")} />
        <InspRow label="Floor" value={`Floor ${selectedRoom.floor}`} />
        {vastu && (
          <>
            <InspSection title="Vastu" />
            <div style={{ fontSize: 11, color: "#16a34a", lineHeight: 1.5 }}>{vastu}</div>
          </>
        )}
      </div>
    );
  }

  if (!spatial) {
    return (
      <div style={{ padding: "40px 16px", textAlign: "center" }}>
        <div style={{ fontSize: 11, color: "#d4d4d4", lineHeight: 2.2 }}>
          Select a room to<br />inspect properties,<br />or generate a layout.
        </div>
      </div>
    );
  }

  const score = compliance?.overall_score;
  const scoreColor = !score ? "#9ca3af" : score >= 90 ? "#16a34a" : score >= 75 ? "#d97706" : "#dc2626";
  const scoreLabel = !score ? "—" : score >= 90 ? "Excellent" : score >= 75 ? "Good" : score >= 60 ? "Marginal" : "Violations";

  const ftW      = Math.round(spatial.plot.width  / 0.3048);
  const ftD      = Math.round(spatial.plot.depth  / 0.3048);
  const totalAreaFt2 = Math.round(spatial.total_built_area * 10.764);
  const totalAreaM2  = spatial.total_built_area;

  return (
    <div style={{ padding: "12px 16px 32px" }}>

      {/* ── DIMENSION block ── */}
      <div style={{
        padding: "10px 12px", background: "#fafaf8", border: "1px solid #f0ede8",
        borderRadius: 6, marginBottom: 8,
      }}>
        <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: "#d4d4d4", marginBottom: 8 }}>
          Dimension
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
          <span style={{ fontSize: 11, color: "#9ca3af" }}>Floor area</span>
          <span style={{ fontSize: 11, fontFamily: "monospace", color: "#1f1f1f", fontWeight: 600 }}>
            {totalAreaFt2.toLocaleString()} ft²
          </span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
          <span style={{ fontSize: 11, color: "#9ca3af" }}>Exterior</span>
          <span style={{ fontSize: 11, fontFamily: "monospace", color: "#6b7280" }}>
            {ftW}′ × {ftD}′
          </span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span style={{ fontSize: 11, color: "#9ca3af" }}>Built area</span>
          <span style={{ fontSize: 11, fontFamily: "monospace", color: "#6b7280" }}>
            {Math.round(totalAreaM2)} m²
          </span>
        </div>
      </div>

      {compliance && (
        <div style={{
          display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: "10px 12px", background: "#fafaf8", border: "1px solid #f0ede8",
          borderRadius: 6, marginBottom: 2,
        }}>
          <div>
            <div style={{ fontSize: 9, color: "#9ca3af", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 3 }}>
              Compliance
            </div>
            <div style={{ fontSize: 11, color: scoreColor, fontWeight: 600 }}>{scoreLabel}</div>
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, color: scoreColor, fontFamily: "monospace" }}>
            {score}%
          </div>
        </div>
      )}

      <InspSection title="Plot" />
      <InspRow label="Size"        value={`${Math.round(spatial.plot.width/0.3048)}′ × ${Math.round(spatial.plot.depth/0.3048)}′`} mono />
      <InspRow label="Area"        value={`${spatial.plot.area ?? Math.round(spatial.plot.width * spatial.plot.depth)} m²`} mono />
      <InspRow label="Orientation" value={`${spatial.plot.facing ?? "North"}-facing`} />
      {spatial.plot.city && <InspRow label="City" value={spatial.plot.city} />}
      <InspRow label="Floors"  value={`G+${spatial.floors - 1}`} />
      <InspRow label="Type"    value={spatial.building_type ?? "Residential"} />

      {compliance && (
        <>
          <InspSection title="FAR & Coverage" />
          <InspRow label="FAR"      value={`${compliance.far_utilized.toFixed(2)} / ${compliance.far_limit.toFixed(1)}`}         mono />
          <InspRow label="Coverage" value={`${compliance.ground_coverage.toFixed(1)}% / ${compliance.ground_coverage_limit}%`}  mono />
          <InspRow label="Height"   value={`${compliance.max_height}m / ${compliance.height_limit}m`}                           mono />

          <InspSection title="Setbacks" />
          {([
            { l: "Front", v: compliance.setback_front, req: compliance.setback_front_required },
            { l: "Side",  v: compliance.setback_side,  req: compliance.setback_side_required  },
            { l: "Rear",  v: compliance.setback_rear,  req: compliance.setback_rear_required  },
          ]).map(({ l, v, req }) => (
            <div key={l} style={{ display: "flex", justifyContent: "space-between", paddingBottom: 6 }}>
              <span style={{ fontSize: 11, color: "#9ca3af" }}>{l}</span>
              <span style={{ fontSize: 11, fontFamily: "monospace", color: v >= req ? "#16a34a" : "#dc2626" }}>
                {v}m {v >= req ? "✓" : `(min ${req}m)`}
              </span>
            </div>
          ))}

          {compliance.checks && compliance.checks.length > 0 && (
            <>
              <InspSection title="Code Checks" />
              {compliance.checks.map((c, i) => (
                <div key={i} style={{ display: "flex", gap: 6, marginBottom: 5 }}>
                  <span style={{ fontSize: 10, color: c.status === "pass" ? "#16a34a" : c.status === "warn" ? "#d97706" : "#dc2626", flexShrink: 0, fontWeight: 700 }}>
                    {c.status === "pass" ? "✓" : c.status === "warn" ? "⚠" : "✗"}
                  </span>
                  <span style={{ fontSize: 10, color: "#9ca3af", flex: 1, lineHeight: 1.4 }}>{c.rule}</span>
                </div>
              ))}
            </>
          )}
        </>
      )}

      <InspSection title="Room Schedule" />
      {spatial.rooms
        .filter(r => r.zone !== "stair")
        .map((r, i) => (
          <div key={i} style={{ display: "flex", justifyContent: "space-between", paddingBottom: 4 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <div style={{ width: 6, height: 6, borderRadius: 1, background: ZONE_STYLE[r.zone]?.fill ?? "#e5e5e5", flexShrink: 0, border: "1px solid rgba(0,0,0,0.08)" }} />
              <span style={{ fontSize: 10, color: "#6b7280" }}>
                {r.name}
                {r.floor > 1 && <span style={{ color: "#d4d4d4" }}> F{r.floor}</span>}
              </span>
            </div>
            <span style={{ fontSize: 10, color: "#9ca3af", fontFamily: "monospace" }}>{r.area}m²</span>
          </div>
        ))}
      <div style={{ borderTop: "1px solid #f5f5f2", marginTop: 4, paddingTop: 8, display: "flex", justifyContent: "space-between" }}>
        <span style={{ fontSize: 11, color: "#9ca3af" }}>Total Built</span>
        <span style={{ fontSize: 11, fontWeight: 700, color: "#1f1f1f", fontFamily: "monospace" }}>{spatial.total_built_area} m²</span>
      </div>

      {compliance?.recommendations && compliance.recommendations.length > 0 && (
        <>
          <InspSection title="Recommendations" />
          {compliance.recommendations.map((rec, i) => (
            <div key={i} style={{ fontSize: 10, color: "#9ca3af", lineHeight: 1.6, borderLeft: "2px solid #f0ede8", paddingLeft: 8, marginBottom: 6 }}>
              {rec}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// ─── History item ───────────────────────────────────────────────────────────────

function HistoryItem({ gen, isActive, onClick }: {
  gen: {
    id?: number | null;
    prompt?: string | null;
    status?: string | null;
    city?: string | null;
    spatialJson?: unknown;
    complianceReport?: unknown;
  };
  isActive: boolean;
  onClick: () => void;
}) {
  const sj   = gen.spatialJson as SpatialJson | null;
  const comp = gen.complianceReport as ComplianceReport | null;
  const rCount = sj?.rooms?.filter(r => r.zone !== "stair").length ?? 0;
  return (
    <div
      onClick={onClick}
      style={{
        padding: "9px 12px", cursor: "pointer", borderRadius: 6,
        background: isActive ? "#fafaf8" : "transparent",
        borderLeft: `3px solid ${isActive ? "#d97706" : "transparent"}`,
        marginBottom: 1, transition: "background 0.12s",
      }}>
      <div style={{ fontSize: 11, color: "#374151", lineHeight: 1.45, marginBottom: 3 }}>
        {gen.prompt}
      </div>
      <div style={{ fontSize: 10, color: "#9ca3af" }}>
        {rCount > 0 && `${rCount} rooms`}
        {gen.city && ` · ${gen.city}`}
        {comp?.overall_score != null && ` · ${comp.overall_score}%`}
      </div>
    </div>
  );
}

// ─── Workspace main ─────────────────────────────────────────────────────────────

const VASTU_CHECKS = [
  { label: "Main Entrance (North / Shubh)", roomType: "porch"          },
  { label: "Kitchen SE (Agni Kon)",         roomType: "kitchen"        },
  { label: "Puja Room NE (Ishaan)",         roomType: "puja_room"      },
  { label: "Master Bedroom SW",             roomType: "master_bedroom" },
  { label: "Circulation Hallway",           roomType: "corridor"       },
];

const EXAMPLE_PROMPTS = [
  "30×40 north-facing 2BHK Lucknow",
  "45×55 3BHK G+1 duplex Noida",
  "60×80 4BHK villa south-facing Mumbai",
  "25×35 1BHK east-facing Delhi",
];

type ActiveGen = {
  id?: number | null;
  spatialJson?: Record<string, unknown> | null;
  complianceReport?: Record<string, unknown> | null;
  prompt?: string | null;
  city?: string | null;
} | null;

export default function Workspace() {
  const [prompt, setPrompt]                         = useState("");
  const [activeGen, setActiveGen]                   = useState<ActiveGen>(null);
  const [genError, setGenError]                     = useState<string | null>(null);
  const [viewMode, setViewMode]                     = useState<"plan" | "3d">("plan");
  const [tool, setTool]                             = useState<ToolMode>("pan");
  const [selectedRoom, setSelectedRoom]             = useState<LayoutRoom | null>(null);
  const [chatMessages, setChatMessages]             = useState<ChatMessage[]>([]);
  const [showModal, setShowModal]                   = useState(false);
  const [pendingOriginalPrompt, setPendingOriginalPrompt] = useState("");
  const chatEndRef    = useRef<HTMLDivElement>(null);
  const promptRef     = useRef<HTMLTextAreaElement>(null);
  const queryClient      = useQueryClient();
  const generateMutation = useGenerateArchitecture();
  const isRunning        = generateMutation.isPending;
  const isRefinementMode = !!activeGen?.id;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, isRunning]);

  // Execute generation with a finalized prompt string
  const handleExecuteGenerate = (userText: string) => {
    setGenError(null);
    setPrompt("");
    setChatMessages((prev) => [...prev, { role: "user", text: userText }]);
    generateMutation.mutate(
      { data: { prompt: userText, ...(isRefinementMode ? { previousGenerationId: activeGen!.id! } : {}) } },
      {
        onSuccess: (data) => {
          const gen    = data as ActiveGen;
          const sj     = gen?.spatialJson as SpatialJson | null;
          const cr     = gen?.complianceReport as ComplianceReport | null;
          setActiveGen(gen);
          setChatMessages((prev) => [...prev, {
            role: "assistant", status: "done",
            genRef: gen,
            rooms:        (sj?.rooms ?? []).filter((r) => r.zone !== "stair").length,
            floors:       sj?.floors ?? 1,
            score:        cr?.overall_score,
            city:         gen?.city ?? undefined,
            buildingType: sj?.building_type,
          }]);
          queryClient.invalidateQueries({ queryKey: getListGenerationsQueryKey() });
        },
        onError: (err) => {
          const error = err instanceof Error ? err.message : "Generation failed — try again";
          setGenError(error);
          setChatMessages((prev) => [...prev, { role: "assistant", status: "error", error }]);
        },
      },
    );
  };

  // Called by send button / Enter key — opens modal for new prompts, direct for refinements
  const handleInitiate = () => {
    if (!prompt.trim() || isRunning) return;
    if (isRefinementMode) {
      handleExecuteGenerate(prompt.trim());
    } else {
      setPendingOriginalPrompt(prompt.trim());
      setShowModal(true);
    }
  };

  // Called when modal confirms requirements
  const handleModalConfirm = (req: ArchitecturalRequirements, builtPrompt: string) => {
    setShowModal(false);
    handleExecuteGenerate(builtPrompt);
  };

  // Called when user wants to skip modal and use original prompt directly
  const handleModalDirect = () => {
    setShowModal(false);
    handleExecuteGenerate(pendingOriginalPrompt);
  };

  const spatial    = activeGen?.spatialJson    as SpatialJson       | null | undefined;
  const compliance = activeGen?.complianceReport as ComplianceReport | null | undefined;
  const editMode   = tool === "select";

  return (
    <Layout>
      <div style={{ flex: 1, display: "flex", height: "100%", overflow: "hidden", background: "#f0ede8" }}>

        {/* ── LEFT: Chat Console ───────────────────────────────────────────── */}
        <div style={{ width: 284, flexShrink: 0, background: "#141414", display: "flex", flexDirection: "column", overflow: "hidden" }}>

          {/* Header */}
          <div style={{ padding: "13px 16px 11px", borderBottom: "1px solid #222" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <div style={{ width: 7, height: 7, background: "#d97706", borderRadius: "50%", flexShrink: 0 }} />
              <span style={{ fontSize: 11, fontWeight: 700, color: "#f5f5f5", letterSpacing: "0.04em" }}>AI ARCHITECT</span>
            </div>
            <div style={{ fontSize: 10, color: "#4b5563", marginTop: 2 }}>
              Computational floor plan generator
            </div>
          </div>

          {/* Messages scroll area */}
          <div style={{ flex: 1, overflowY: "auto", padding: "12px 10px 4px" }}>

            {/* Welcome state */}
            {chatMessages.length === 0 && !isRunning && (
              <div style={{ paddingBottom: 8 }}>
                <div style={{ fontSize: 11, color: "#4b5563", lineHeight: 1.85, marginBottom: 16 }}>
                  Describe any residential plot in natural language. I'll generate a complete floor plan — rooms, walls, doors, windows, and Vastu compliance.
                </div>
                <div style={{ fontSize: 9, fontWeight: 700, color: "#374151", textTransform: "uppercase", letterSpacing: "0.10em", marginBottom: 7 }}>
                  Try an example
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  {EXAMPLE_PROMPTS.map((p) => (
                    <button key={p} onClick={() => { setPrompt(p); promptRef.current?.focus(); }}
                      style={{ textAlign: "left", background: "#1c1c1c", border: "1px solid #2a2a2a", borderRadius: 7, padding: "7px 10px", fontSize: 10, color: "#9ca3af", cursor: "pointer", lineHeight: 1.45, transition: "border-color 0.12s" }}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Chat thread */}
            {chatMessages.map((msg, i) => {
              if (msg.role === "user") {
                return (
                  <div key={i} style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
                    <div style={{ maxWidth: "84%", background: "#292210", border: "1px solid #3d2e0e", borderRadius: "12px 12px 3px 12px", padding: "8px 11px" }}>
                      <div style={{ fontSize: 11, color: "#fde68a", lineHeight: 1.55 }}>{msg.text}</div>
                    </div>
                  </div>
                );
              }
              if (msg.role === "assistant" && msg.status === "done") {
                const isActive = activeGen?.id === msg.genRef?.id;
                const scoreColor = !msg.score ? "#6b7280" : msg.score >= 90 ? "#16a34a" : msg.score >= 75 ? "#d97706" : "#dc2626";
                return (
                  <div key={i} style={{ marginBottom: 10 }}>
                    <div
                      onClick={() => { setActiveGen(msg.genRef); setSelectedRoom(null); }}
                      style={{ background: isActive ? "#0f1f12" : "#1a1a1a", border: `1px solid ${isActive ? "#16a34a44" : "#252525"}`, borderRadius: "3px 12px 12px 12px", padding: "10px 12px", cursor: "pointer", transition: "all 0.15s" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 7 }}>
                        <div style={{ width: 5, height: 5, background: "#16a34a", borderRadius: "50%", flexShrink: 0 }} />
                        <span style={{ fontSize: 10, fontWeight: 700, color: "#16a34a", textTransform: "uppercase", letterSpacing: "0.06em" }}>Floor plan ready</span>
                        {isActive && <span style={{ marginLeft: "auto", fontSize: 9, color: "#16a34a", background: "#0f2e14", borderRadius: 3, padding: "1px 5px" }}>Active</span>}
                      </div>
                      <div style={{ fontSize: 12, color: "#e5e5e5", fontWeight: 600, marginBottom: 5 }}>
                        {msg.floors > 1 ? `G+${msg.floors - 1}` : "Ground floor"} · {msg.rooms} rooms
                      </div>
                      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                        {msg.score != null && (
                          <span style={{ fontSize: 10, color: scoreColor, fontFamily: "monospace", fontWeight: 600 }}>{msg.score}%</span>
                        )}
                        {msg.buildingType && (
                          <span style={{ fontSize: 10, color: "#4b5563", textTransform: "capitalize" }}>{msg.buildingType}</span>
                        )}
                        {msg.city && (
                          <span style={{ fontSize: 10, color: "#374151", textTransform: "capitalize" }}>· {msg.city}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              }
              if (msg.role === "assistant" && msg.status === "error") {
                return (
                  <div key={i} style={{ marginBottom: 10 }}>
                    <div style={{ background: "#1a0f0f", border: "1px solid #3a1515", borderRadius: "3px 12px 12px 12px", padding: "10px 12px" }}>
                      <div style={{ fontSize: 10, color: "#f87171", fontWeight: 600, marginBottom: 3 }}>Generation failed</div>
                      <div style={{ fontSize: 10, color: "#6b7280", lineHeight: 1.45 }}>{msg.error}</div>
                    </div>
                  </div>
                );
              }
              return null;
            })}

            {/* Typing indicator while generating */}
            {isRunning && (
              <div style={{ marginBottom: 10 }}>
                <div style={{ background: "#1a1a1a", border: "1px solid #252525", borderRadius: "3px 12px 12px 12px", padding: "10px 12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 7 }}>
                    <Loader2 size={10} className="animate-spin" style={{ color: "#d97706", flexShrink: 0 }} />
                    <span style={{ fontSize: 10, fontWeight: 600, color: "#d97706" }}>Generating floor plan…</span>
                  </div>
                  <AiComputeLog running={isRunning} />
                </div>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Input area */}
          <div style={{ padding: "8px 10px 12px", borderTop: "1px solid #1e1e1e" }}>
            {/* Refine hint */}
            {isRefinementMode && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <GitBranch size={9} style={{ color: "#d97706", flexShrink: 0 }} />
                  <span style={{ fontSize: 9, color: "#6b7280" }}>Refining existing plan</span>
                </div>
                <button
                  onClick={() => { setActiveGen(null); setChatMessages([]); setGenError(null); setSelectedRoom(null); }}
                  style={{ fontSize: 9, color: "#d97706", background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                  New session
                </button>
              </div>
            )}
            <div style={{ display: "flex", gap: 6, alignItems: "flex-end", background: "#1e1e1e", borderRadius: 10, padding: "7px 10px", border: "1px solid #2a2a2a" }}>
              <textarea
                ref={promptRef}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleInitiate(); } }}
                placeholder={isRefinementMode ? "Add balcony, change to 4BHK…" : "45×55 3BHK north duplex Lucknow…"}
                rows={2}
                style={{ flex: 1, resize: "none", border: "none", background: "none", color: "#e5e5e5", fontSize: 11, lineHeight: 1.5, outline: "none", fontFamily: "inherit" }}
              />
              <button
                onClick={handleInitiate}
                disabled={isRunning || !prompt.trim()}
                style={{ padding: "7px 11px", borderRadius: 8, border: "none", background: !isRunning && prompt.trim() ? "#d97706" : "#242424", color: !isRunning && prompt.trim() ? "#ffffff" : "#4b5563", cursor: isRunning || !prompt.trim() ? "not-allowed" : "pointer", flexShrink: 0, display: "flex", alignItems: "center", transition: "all 0.15s" }}>
                {isRunning ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
              </button>
            </div>
          </div>
        </div>

        {/* ── CENTER: Drafting canvas ──────────────────────────────────────── */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", position: "relative", minWidth: 0 }}>

          <div style={{ flex: 1, overflow: "hidden", position: "relative" }}>
            {viewMode === "plan" && (
              <BlueprintCanvas
                spatialJson={spatial}
                active={isRunning}
                error={genError}
                editMode={editMode}
                onRoomSelect={setSelectedRoom}
              />
            )}
            {viewMode === "3d" && spatial && (
              <ThreeViewer spatialJson={spatial} />
            )}
            {viewMode === "3d" && !spatial && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", background: "#f0ede8", color: "#d4d4d4", fontSize: 12 }}>
                Generate a layout first
              </div>
            )}
          </div>

          {/* Floating bottom toolbar */}
          <div style={{ position: "absolute", bottom: 20, left: "50%", transform: "translateX(-50%)", zIndex: 10 }}>
            <BottomToolbar
              tool={tool}
              setTool={setTool}
              viewMode={viewMode}
              setViewMode={setViewMode}
              hasGeneration={!!spatial}
            />
          </div>
        </div>

        {/* ── RIGHT: Context Inspector ──────────────────────────────────────── */}
        <div style={{ width: 256, flexShrink: 0, background: "#ffffff", borderLeft: "1px solid #e8e5e2", display: "flex", flexDirection: "column", overflow: "hidden" }}>

          {/* Header */}
          <div style={{ padding: "13px 16px 10px", borderBottom: "1px solid #f0ede8", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "#9ca3af" }}>
              Inspector
            </div>
            {selectedRoom && (
              <button
                onClick={() => setSelectedRoom(null)}
                style={{ fontSize: 9, color: "#d4d4d4", background: "none", border: "none", cursor: "pointer", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Clear
              </button>
            )}
          </div>

          <div style={{ flex: 1, overflowY: "auto" }}>
            <InspectorPanel
              spatial={spatial}
              compliance={compliance}
              selectedRoom={selectedRoom}
            />
          </div>
        </div>
      </div>

      {/* ── Requirements intake modal ─────────────────────────────────────── */}
      {showModal && (
        <RequirementsModal
          initialRequirements={parsePromptToRequirements(pendingOriginalPrompt)}
          originalPrompt={pendingOriginalPrompt}
          onConfirm={handleModalConfirm}
          onCancel={() => setShowModal(false)}
          onDirect={handleModalDirect}
        />
      )}
    </Layout>
  );
}
