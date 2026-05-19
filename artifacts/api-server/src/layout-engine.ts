/**
 * Architectural Layout Engine v5
 *
 * Pipeline: prompt → typology → adjacency graph → vastu placement →
 *   circulation hallway → room packing → wall graph → openings → windows
 *
 * Vastu rules (north-facing default):
 *   Kitchen  → SE quadrant (right side of service zone)
 *   Puja     → NE quadrant (right side of public zone)
 *   Master   → SW quadrant (left of private zone) — already leftmost
 *   Entry    → North (front porch)
 */

// ─── Constants ────────────────────────────────────────────────────────────────

const WT      = 0.23; // 230 mm masonry wall
const PORCH_D = 1.50; // entry verandah depth
const STAIR_W = 1.35; // NBC minimum stair width
const STAIR_D = 3.50; // stair flight + half-landing
const HALL_H  = 1.20; // circulation corridor depth

const PUB_H  = 5.00; // living/dining zone depth
const SVC_H  = 4.20; // kitchen/service zone depth
const PRIV_H = 5.00; // bedroom zone depth

const MIN_LIVING_W  = 3.0;
const MIN_DINING_W  = 2.4;
const MIN_KITCHEN_W = 1.8;
const MIN_BATH_W    = 1.2;
const MIN_BED_W     = 2.4; const MIN_BED_H = 3.0;

const TGT_LIVING_W  = 5.5;
const TGT_DINING_W  = 4.5;
const TGT_FAMILY_W  = 5.0;
const TGT_PUJA_W    = 2.5;
const TGT_KITCHEN_W = 3.5;
const TGT_UTILITY_W = 3.0;
const TGT_BATH_W    = 2.0;
const TGT_SERVANT_W = 3.5;
const TGT_BED_W     = 4.5;

// silence unused
void MIN_LIVING_W; void MIN_DINING_W; void MIN_BED_W;

// ─── Public Types ─────────────────────────────────────────────────────────────

export type RoomZone = "porch" | "public" | "service" | "private" | "stair" | "corridor";

export interface LayoutRoom {
  type: string;
  name: string;
  x: number; y: number;
  width: number; height: number;
  floor: number;
  area: number;
  zone: RoomZone;
}

export interface WallSegment {
  x1: number; y1: number;
  x2: number; y2: number;
  type: "external" | "internal";
}

export interface Staircase {
  x: number; y: number;
  width: number; height: number;
  connectsFloors: number[];
}

export interface DoorSwing {
  cx: number; cy: number;
  width: number;
  wall: "N" | "S" | "E" | "W";
  roomIdx: number;
}

export interface WindowOpening {
  x1: number; y1: number;
  x2: number; y2: number;
  wall: "N" | "S" | "E" | "W";
  floor: number;
}

export interface AdjacencyEdge {
  fromRoom: number;
  toRoom: number;
  relationship: "direct" | "circulation" | "service";
}

export interface CirculationNode {
  x: number; y: number;
  floor: number;
  type: "hallway" | "landing" | "stairhead" | "entry";
}

export interface LayoutResult {
  rooms: LayoutRoom[];
  walls: WallSegment[];
  stairs: Staircase[];
  doors: DoorSwing[];
  windows: WindowOpening[];
  buildableZone: { x: number; y: number; width: number; height: number };
  adjacencyGraph: AdjacencyEdge[];
  circulationNodes: CirculationNode[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const r2 = (n: number) => Math.round(n * 100) / 100;
const r1 = (n: number) => Math.round(n * 10)  / 10;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

function makeRoom(
  type: string, name: string,
  x: number, y: number, w: number, h: number,
  floor: number, zone: RoomZone,
): LayoutRoom {
  return { type, name, x: r2(x), y: r2(y), width: r2(w), height: r2(h), floor, area: r1(r2(w) * r2(h)), zone };
}

// ─── Zone Room Placer ─────────────────────────────────────────────────────────
// Places rooms left-to-right; last spec is the "fill" (absorbs remaining width).

interface RoomSpec {
  type: string;
  name: string;
  targetW: number;
  minW: number;
  zone: RoomZone;
  doorWall: "N" | "S" | "E" | "W";
  doorW?: number;
}

function placeZoneRooms(
  specs: RoomSpec[],
  bx: number, y: number, zoneH: number, floor: number, bw: number,
  rooms: LayoutRoom[], doors: DoorSwing[],
): void {
  const fillSpec = specs[specs.length - 1];
  const primary  = specs.slice(0, -1);
  const primaryW = primary.reduce((sum, s) => sum + s.targetW + WT, 0);
  const fillW    = r2(clamp(bw - primaryW, fillSpec.minW, bw));
  const widths   = [...primary.map((s) => s.targetW), fillW];

  let x = bx;
  specs.forEach((spec, i) => {
    const w   = r2(widths[i]);
    const idx = rooms.length;
    rooms.push(makeRoom(spec.type, spec.name, x, y, w, zoneH, floor, spec.zone));
    const dw = spec.doorW ?? 0.9;
    if      (spec.doorWall === "N") doors.push({ cx: r2(x + w * 0.45), cy: y,              width: dw, wall: "N", roomIdx: idx });
    else if (spec.doorWall === "W") doors.push({ cx: x,                cy: r2(y + zoneH * 0.4), width: dw, wall: "W", roomIdx: idx });
    else if (spec.doorWall === "E") doors.push({ cx: r2(x + w),        cy: r2(y + zoneH * 0.5), width: dw, wall: "E", roomIdx: idx });
    else                            doors.push({ cx: r2(x + w * 0.5),  cy: r2(y + zoneH),   width: dw, wall: "S", roomIdx: idx });
    x = r2(x + w + WT);
  });
}

// ─── Wall Generation ──────────────────────────────────────────────────────────

function generateWalls(
  rooms: LayoutRoom[],
  bx: number, by: number, bw: number, bd: number,
): WallSegment[] {
  const map = new Map<string, WallSegment>();
  const addEdge = (x1: number, y1: number, x2: number, y2: number, type: "external" | "internal") => {
    const [ax, ay, bx2, by2] = x1 < x2 || (x1 === x2 && y1 < y2) ? [x1, y1, x2, y2] : [x2, y2, x1, y1];
    const key = `${r2(ax)},${r2(ay)},${r2(bx2)},${r2(by2)}`;
    const existing = map.get(key);
    if (existing) { map.set(key, { ...existing, type: "internal" }); }
    else { map.set(key, { x1: r2(ax), y1: r2(ay), x2: r2(bx2), y2: r2(by2), type }); }
  };
  for (const r of rooms) {
    if (r.floor !== 1) continue;
    const ex = r2(r.x + r.width);
    const ey = r2(r.y + r.height);
    addEdge(r.x, r.y,  ex,  r.y,  Math.abs(r.y - by)      < 0.05 ? "external" : "internal");
    addEdge(r.x, ey,   ex,  ey,   Math.abs(ey - (by + bd)) < 0.05 ? "external" : "internal");
    addEdge(r.x, r.y,  r.x, ey,   Math.abs(r.x - bx)      < 0.05 ? "external" : "internal");
    addEdge(ex,  r.y,  ex,  ey,   Math.abs(ex - (bx + bw)) < 0.05 ? "external" : "internal");
  }
  return [...map.values()];
}

// ─── Window Generation ────────────────────────────────────────────────────────
// Places windows on rooms whose edges touch the buildable zone boundary.

function generateWindows(
  rooms: LayoutRoom[],
  bz: { x: number; y: number; width: number; height: number },
): WindowOpening[] {
  const SNAP   = 0.15;
  const INSET  = 0.15; // fraction inset from room edge for window span
  const wins: WindowOpening[] = [];

  for (const r of rooms) {
    if (r.zone === "stair") continue;
    const rRight = r.x + r.width;
    const rBot   = r.y + r.height;
    const bRight = bz.x + bz.width;
    const bBot   = bz.y + bz.height;

    if (Math.abs(r.y   - bz.y)  < SNAP) wins.push({ x1: r.x + r.width * INSET, y1: r.y,   x2: r.x + r.width * (1 - INSET), y2: r.y,   wall: "N", floor: r.floor });
    if (Math.abs(rBot  - bBot)   < SNAP) wins.push({ x1: r.x + r.width * INSET, y1: rBot,  x2: r.x + r.width * (1 - INSET), y2: rBot,  wall: "S", floor: r.floor });
    if (Math.abs(r.x   - bz.x)  < SNAP) wins.push({ x1: r.x, y1: r.y + r.height * INSET,  x2: r.x, y2: r.y + r.height * (1 - INSET),  wall: "W", floor: r.floor });
    if (Math.abs(rRight - bRight) < SNAP) wins.push({ x1: rRight, y1: r.y + r.height * INSET, x2: rRight, y2: r.y + r.height * (1 - INSET), wall: "E", floor: r.floor });
  }
  return wins;
}

// ─── Adjacency Graph ──────────────────────────────────────────────────────────
// Rooms sharing a wall edge are "adjacent". Circulation/stair adjacencies noted.

function buildAdjacencyGraph(rooms: LayoutRoom[]): AdjacencyEdge[] {
  const SNAP = 0.30;
  const edges: AdjacencyEdge[] = [];

  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const a = rooms[i]; const b = rooms[j];
      if (a.floor !== b.floor) continue;
      const aR = a.x + a.width; const aB = a.y + a.height;
      const bR = b.x + b.width; const bB = b.y + b.height;
      const hAdj = Math.abs(aR - b.x) < SNAP || Math.abs(bR - a.x) < SNAP;
      const vAdj = Math.abs(aB - b.y) < SNAP || Math.abs(bB - a.y) < SNAP;
      const vOvl = Math.min(aB, bB) - Math.max(a.y, b.y) > 0.4;
      const hOvl = Math.min(aR, bR) - Math.max(a.x, b.x) > 0.4;
      if ((hAdj && vOvl) || (vAdj && hOvl)) {
        const isCirc = a.zone === "stair" || b.zone === "stair" || a.zone === "corridor" || b.zone === "corridor";
        const isSvc  = a.zone === "service" || b.zone === "service";
        edges.push({ fromRoom: i, toRoom: j, relationship: isCirc ? "circulation" : isSvc ? "service" : "direct" });
      }
    }
  }
  return edges;
}

// ─── Bedroom Zone Placer ──────────────────────────────────────────────────────

function placeBedZone(
  bx: number, y: number, bw: number, h: number, floor: number,
  count: number,
  labels: [string, string][],
  rooms: LayoutRoom[], doors: DoorSwing[],
): void {
  let x = bx;
  for (let i = 0; i < count; i++) {
    const [type, name] = labels[i] ?? ["bedroom", `Bedroom ${i + 1}`];
    const idx = rooms.length;
    rooms.push(makeRoom(type, name, x, y, TGT_BED_W, h, floor, "private"));
    doors.push({ cx: r2(x + TGT_BED_W * 0.5), cy: y, width: 0.9, wall: "N", roomIdx: idx });
    x = r2(x + TGT_BED_W + WT);
  }
  const fills: Array<[string, string, number]> = [
    ["walk_in_closet", "Walk-in Closet",  3.5],
    ["ensuite_bath",   "Ensuite Bath",    2.5],
    ["study",          "Study Room",      4.5],
    ["dressing",       "Dressing Room",   3.0],
    ["balcony",        "Balcony",         3.5],
    ["open_terrace",   "Open Terrace",   99.0],
  ];
  for (let fi = 0; fi < fills.length; fi++) {
    const rem = r2((bx + bw) - x);
    if (rem < 1.5) break;
    const [type, rawName, tgt] = fills[fi];
    const isLast = fi === fills.length - 1;
    const name = floor > 1 ? `${rawName} (F${floor})` : rawName;
    const w    = isLast ? rem : r2(Math.min(rem, tgt));
    const idx  = rooms.length;
    rooms.push(makeRoom(type, name, x, y, w, h, floor, "private"));
    doors.push({ cx: r2(x + w * 0.5), cy: y, width: 0.75, wall: "N", roomIdx: idx });
    x = r2(x + w + WT);
  }
}

// ─── Ground Floor Layout ──────────────────────────────────────────────────────

function layoutGroundFloor(
  bx: number, by: number, bw: number, bd: number,
  floors: number, numBeds: number,
  rooms: LayoutRoom[], stairs: Staircase[], doors: DoorSwing[],
): { stairX: number; stairY: number; svcZoneY: number; hallY: number } {
  let y = by;

  // ── 1. Entry Porch ────────────────────────────────────────────────────────
  rooms.push(makeRoom("porch", "Entry Porch", bx, y, bw, PORCH_D, 1, "porch"));
  y = r2(y + PORCH_D + WT);

  // ── 2. Public Zone: Living | Dining | [Family] | Foyer(fill) + Puja(NE/right edge) ─
  // Puja is PINNED to the right edge (NE corner, vastu).
  // Remaining rooms fill left-to-right up to just before puja.
  const hasPuja   = bw >= 8;
  const pujaW     = hasPuja ? TGT_PUJA_W : 0;
  const pubAvailW = hasPuja ? r2(bw - pujaW - WT) : bw;

  const foyerName = bw >= 12 ? "Entrance Foyer" : "Foyer";
  const pubSpecs: RoomSpec[] = [
    { type: "living_room", name: "Living Room", targetW: TGT_LIVING_W, minW: 3.0, zone: "public", doorWall: "N", doorW: 1.0 },
    { type: "dining_room", name: "Dining Room", targetW: TGT_DINING_W, minW: 2.4, zone: "public", doorWall: "W", doorW: 1.2 },
  ];
  if (bw >= 14) pubSpecs.push({ type: "family_room", name: "Family Room", targetW: TGT_FAMILY_W, minW: 2.8, zone: "public", doorWall: "W" });
  // Foyer is fill — absorbs space between right-side rooms and puja
  pubSpecs.push({ type: "foyer", name: foyerName, targetW: 3.0, minW: 1.2, zone: "public", doorWall: "N" });

  placeZoneRooms(pubSpecs, bx, y, PUB_H, 1, pubAvailW, rooms, doors);

  // Puja Room pinned to NE (right edge of public zone)
  if (hasPuja) {
    const pujaX   = r2(bx + bw - pujaW);
    const pujaIdx = rooms.length;
    rooms.push(makeRoom("puja_room", "Puja Room", pujaX, y, pujaW, PUB_H, 1, "public"));
    doors.push({ cx: r2(pujaX + pujaW * 0.5), cy: r2(y + PUB_H), width: 0.75, wall: "S", roomIdx: pujaIdx });
  }

  y = r2(y + PUB_H + WT);
  const svcZoneY = y;

  // ── 3. Service Zone: Stair(NW) | Utility | Bath(s) | Servant | Kitchen(SE) ─
  // Staircase placed first (left side = NW for north-facing)
  const hasStairs = floors > 1;
  const stairX = bx;
  const stairY = y;

  if (hasStairs) {
    stairs.push({
      x: r2(bx), y: r2(y),
      width: STAIR_W, height: STAIR_D,
      connectsFloors: Array.from({ length: floors }, (_, i) => i + 1),
    });
    rooms.push(makeRoom("staircase", "Staircase", bx, y, STAIR_W, STAIR_D, 1, "stair"));
  }

  const stairGap = hasStairs ? STAIR_W + WT : 0;
  const svcBx    = r2(bx + stairGap);
  const svcW     = r2(bw - stairGap);
  const bathCount = bw >= 16 ? 2 : 1;

  // Kitchen PINNED to SE (right edge of service zone, vastu south-east).
  // Remaining service rooms fill left-to-right up to just before kitchen.
  const kitchW    = r2(Math.min(TGT_KITCHEN_W + Math.max(0, (svcW - 14) * 0.08), 5.5));
  const kitchX    = r2(bx + bw - kitchW);
  const svcAvailW = r2(svcW - kitchW - WT);

  // Servant is the fill — absorbs any remaining gap between baths and kitchen zone
  const svcSpecs: RoomSpec[] = [
    { type: "utility",  name: "Utility Room", targetW: TGT_UTILITY_W, minW: 1.8, zone: "service", doorWall: "S", doorW: 0.8 },
    ...Array.from({ length: bathCount }, (_, i): RoomSpec => ({
      type: "bathroom", name: i === 0 ? "Toilet/Bath" : "Bathroom 2",
      targetW: TGT_BATH_W, minW: 1.2, zone: "service", doorWall: "W", doorW: 0.75,
    })),
    { type: "servant_room", name: "Servant Room", targetW: TGT_SERVANT_W, minW: 2.0, zone: "service", doorWall: "S" },
  ];
  placeZoneRooms(svcSpecs, svcBx, y, SVC_H, 1, svcAvailW, rooms, doors);

  // Kitchen at SE corner (right edge, vastu compliant)
  const kitchIdx = rooms.length;
  rooms.push(makeRoom("kitchen", "Kitchen", kitchX, y, kitchW, SVC_H, 1, "service"));
  doors.push({ cx: r2(kitchX + kitchW * 0.5), cy: y, width: 0.9, wall: "N", roomIdx: kitchIdx });
  y = r2(y + SVC_H + WT);

  // ── 4. Circulation Hallway (NEW) ──────────────────────────────────────────
  const hallY = y;
  rooms.push(makeRoom("corridor", "Hallway / Corridor", bx, hallY, bw, HALL_H, 1, "corridor"));
  // Hallway doors not rendered as arcs (it's open)
  y = r2(y + HALL_H + WT);

  // ── 5. Private Zone: Master(SW/left) | Bed2 | ... ────────────────────────
  const privH = r2(clamp(bd - (y - by), MIN_BED_H, PRIV_H));
  if (privH < MIN_BED_H) return { stairX, stairY, svcZoneY, hallY };

  const bedsOnF1 = Math.max(1, Math.min(numBeds, floors > 1 ? Math.ceil(numBeds / 2) : numBeds));
  // Master bedroom is placed first = leftmost = SW quadrant (vastu south-west)
  placeBedZone(bx, y, bw, privH, 1, bedsOnF1, [
    ["master_bedroom", "Master Bedroom"],
    ["bedroom",        "Bedroom 2"],
    ["bedroom",        "Bedroom 3"],
    ["bedroom",        "Bedroom 4"],
  ], rooms, doors);

  return { stairX, stairY, svcZoneY, hallY };
}

// ─── Upper Floor Layout ───────────────────────────────────────────────────────

function layoutUpperFloor(
  floor: number,
  bx: number, by: number, bw: number, bd: number,
  stairX: number, stairY: number,
  svcZoneY: number,
  bedsThisFloor: number,
  firstBedNumber: number,
  rooms: LayoutRoom[], doors: DoorSwing[],
  circulationNodes: CirculationNode[],
) {
  // Staircase landing
  rooms.push(makeRoom("staircase", "Staircase", stairX, stairY, STAIR_W, STAIR_D, floor, "stair"));
  circulationNodes.push({ x: r2(stairX + STAIR_W / 2), y: r2(stairY + STAIR_D / 2), floor, type: "stairhead" });

  // Upper bathroom(s) aligned with GF service zone
  const bathCount = bw >= 16 ? 2 : 1;
  const bathW = r2(clamp(bw * 0.10, 1.2, 2.5));
  for (let b = 0; b < bathCount; b++) {
    const bx2   = r2(bx + bw - bathW * (b + 1) - WT * b);
    const label = b === 0 ? `Bathroom (F${floor})` : `Ensuite (F${floor})`;
    const idx   = rooms.length;
    rooms.push(makeRoom("bathroom", label, bx2, svcZoneY, bathW, SVC_H, floor, "service"));
    doors.push({ cx: bx2, cy: r2(svcZoneY + SVC_H * 0.4), width: 0.75, wall: "W", roomIdx: idx });
  }

  // Upper hallway
  const hallYU = r2(svcZoneY + SVC_H + WT);
  rooms.push(makeRoom("corridor", `Landing (F${floor})`, bx, hallYU, bw, HALL_H, floor, "corridor"));
  circulationNodes.push({ x: r2(bx + bw / 2), y: r2(hallYU + HALL_H / 2), floor, type: "landing" });

  // Upper bedrooms
  const privY = r2(hallYU + HALL_H + WT);
  const privH = r2(clamp(r2(by + bd) - privY, MIN_BED_H, PRIV_H));
  if (privH < MIN_BED_H) return;

  const bedLabels: [string, string][] = Array.from({ length: bedsThisFloor }, (_, i): [string, string] => {
    const n = firstBedNumber + i;
    if (floor === 2 && i === 0) return ["master_bedroom", "Master Bed (F2)"];
    return ["bedroom", `Bedroom ${n}`];
  });
  placeBedZone(bx, privY, bw, privH, floor, bedsThisFloor, bedLabels, rooms, doors);
}

// ─── Main Export ──────────────────────────────────────────────────────────────

export function runLayout(params: {
  plotW: number;
  plotD: number;
  setbackFront: number;
  setbackRear: number;
  setbackSide: number;
  floors: number;
  buildingType: string;
  numBedrooms?: number;
}): LayoutResult {
  const { plotW, plotD, setbackFront, setbackRear, setbackSide, floors } = params;
  const numBeds = params.numBedrooms ?? (floors >= 2 ? 3 : 2);

  const bx = setbackSide;
  const by = setbackFront;
  const bw = r2(plotW - setbackSide * 2);
  const bd = r2(plotD - setbackFront - setbackRear);

  const rooms: LayoutRoom[]   = [];
  const walls: WallSegment[]  = [];
  const stairs: Staircase[]   = [];
  const doors: DoorSwing[]    = [];
  const circulationNodes: CirculationNode[] = [];

  // Entry circulation node
  circulationNodes.push({ x: r2(bx + bw / 2), y: by, floor: 1, type: "entry" });

  const { stairX, stairY, svcZoneY } = layoutGroundFloor(
    bx, by, bw, bd, floors, numBeds, rooms, stairs, doors,
  );

  // GF hallway circulation node
  const hallY = svcZoneY + SVC_H + WT;
  circulationNodes.push({ x: r2(bx + bw / 2), y: r2(hallY + HALL_H / 2), floor: 1, type: "hallway" });

  // Distribute bedrooms across upper floors
  const bedsOnF1    = Math.max(1, Math.min(numBeds, floors > 1 ? Math.ceil(numBeds / 2) : numBeds));
  const bedsOnUpper = Math.max(0, numBeds - bedsOnF1);
  const upperFloorCount = Math.max(1, floors - 1);

  let bedNumberCursor = bedsOnF1 + 1;
  for (let f = 2; f <= floors; f++) {
    const isLast        = f === floors;
    const bedsRemaining = numBeds - (bedNumberCursor - 1);
    const bedsThisFloor = isLast ? Math.max(1, bedsRemaining) : Math.max(1, Math.ceil(bedsOnUpper / upperFloorCount));
    layoutUpperFloor(f, bx, by, bw, bd, stairX, stairY, svcZoneY, bedsThisFloor, bedNumberCursor, rooms, doors, circulationNodes);
    bedNumberCursor += bedsThisFloor;
  }

  const wallSegs     = generateWalls(rooms, bx, by, bw, bd);
  walls.push(...wallSegs);

  const windows      = generateWindows(rooms, { x: bx, y: by, width: bw, height: bd });
  const adjacencyGraph = buildAdjacencyGraph(rooms);

  return {
    rooms,
    walls,
    stairs,
    doors,
    windows,
    buildableZone: { x: bx, y: by, width: bw, height: bd },
    adjacencyGraph,
    circulationNodes,
  };
}
