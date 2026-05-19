/**
 * Deterministic Architectural Layout Engine
 *
 * Zone order (front → rear, Indian residential convention):
 *   Porch → Public (living/dining/family) → Service (stair/kitchen/bath/utility)
 *   → Private (bedrooms + study/dressing) → Rear garden (open, unbuilt)
 *
 * Design philosophy:
 *   - Zone DEPTHS are realistic fixed ranges (not proportional to plot depth).
 *     A bedroom is 4–5 m deep in a hut AND in a mansion.
 *   - Zone WIDTHS fill the FULL buildable width (bw) by tiling rooms.
 *   - Each zone has "primary" rooms with target widths, followed by "fill"
 *     rooms that absorb remaining width with contextually appropriate names.
 *   - The rear of the plot past all zones is left as garden / open area.
 */

// ─── Wall thickness ─────────────────────────────────────────────────────────

const WT      = 0.23; // 230 mm internal masonry wall
const PORCH_D = 1.50; // entry porch / verandah depth
const STAIR_W = 1.35; // NBC minimum clear stair width
const STAIR_D = 3.50; // stair flight + half-landing

// ─── Realistic zone depths (fixed, not plot-proportional) ──────────────────
// These represent what an architect actually designs, regardless of plot size.

const PUB_H  = 5.00; // Living/dining zone depth
const SVC_H  = 4.20; // Kitchen/service zone depth
const PRIV_H = 5.00; // Bedroom zone depth

// ─── NBC India minimum room dimensions ─────────────────────────────────────

const MIN_LIVING_W  = 3.0; const MIN_LIVING_H  = 3.0;
const MIN_DINING_W  = 2.4;
const MIN_KITCHEN_W = 1.8; const MIN_KITCHEN_H = 2.4;
const MIN_BATH_W    = 1.2;
const MIN_BED_W     = 2.4; const MIN_BED_H     = 3.0;

void MIN_LIVING_H; void MIN_KITCHEN_H;

// ─── Target room widths for standard rooms (NBC-aware, realistic) ───────────
// Rooms can be wider on a large plot; these are sensible targets.

const TGT_LIVING_W  = 5.5;
const TGT_DINING_W  = 4.5;
const TGT_FAMILY_W  = 5.0;
const TGT_PUJA_W    = 2.5;
const TGT_KITCHEN_W = 3.5;
const TGT_UTILITY_W = 3.0;
const TGT_BATH_W    = 2.0;
const TGT_SERVANT_W = 3.5;
const TGT_BED_W     = 4.5;
const TGT_DRESSG_W  = 3.5;

// ─── Public Types ──────────────────────────────────────────────────────────

export type RoomZone = "porch" | "public" | "service" | "private" | "stair" | "corridor";

export interface LayoutRoom {
  type: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  floor: number;
  area: number;   // m²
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

export interface LayoutResult {
  rooms: LayoutRoom[];
  walls: WallSegment[];
  stairs: Staircase[];
  doors: DoorSwing[];
  buildableZone: { x: number; y: number; width: number; height: number };
}

// ─── Helpers ───────────────────────────────────────────────────────────────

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

// ─── Zone Room Placer ──────────────────────────────────────────────────────
//
// Places a list of rooms left-to-right within a zone, each with a target width.
// The LAST room in `roomSpecs` is the "fill" room — it expands to absorb any
// remaining width (with a sanity min of its own minWidth).
// Returns the array of placed room objects.

interface RoomSpec {
  type: string;
  name: string;
  targetW: number;   // desired width; place as-is if it fits
  minW: number;      // NBC absolute minimum
  zone: RoomZone;
  doorWall: "N" | "S" | "E" | "W";
  doorW?: number;    // door leaf width (default 0.9)
}

function placeZoneRooms(
  specs: RoomSpec[],
  bx: number, y: number, zoneH: number, floor: number, bw: number,
  rooms: LayoutRoom[], doors: DoorSwing[],
): void {
  // Compute how much width the non-fill rooms consume
  const fillSpec = specs[specs.length - 1];
  const primary  = specs.slice(0, -1);

  const primaryW = primary.reduce((sum, s) => sum + s.targetW + WT, 0);
  const fillW    = r2(clamp(bw - primaryW, fillSpec.minW, bw));

  const widths = [...primary.map((s) => s.targetW), fillW];

  let x = bx;
  specs.forEach((spec, i) => {
    const w   = r2(widths[i]);
    const idx = rooms.length;
    rooms.push(makeRoom(spec.type, spec.name, x, y, w, zoneH, floor, spec.zone));

    const dw  = spec.doorW ?? 0.9;
    if (spec.doorWall === "N") {
      doors.push({ cx: r2(x + w * 0.45), cy: y,            width: dw, wall: "N", roomIdx: idx });
    } else if (spec.doorWall === "W") {
      doors.push({ cx: x,                cy: r2(y + zoneH * 0.4), width: dw, wall: "W", roomIdx: idx });
    } else if (spec.doorWall === "E") {
      doors.push({ cx: r2(x + w),        cy: r2(y + zoneH * 0.5), width: dw, wall: "E", roomIdx: idx });
    } else {
      doors.push({ cx: r2(x + w * 0.5), cy: r2(y + zoneH),        width: dw, wall: "S", roomIdx: idx });
    }

    x = r2(x + w + WT);
  });
}

// ─── Wall Generation ───────────────────────────────────────────────────────

function generateWalls(
  rooms: LayoutRoom[],
  bx: number, by: number, bw: number, bd: number,
): WallSegment[] {
  const map = new Map<string, WallSegment>();

  const addEdge = (x1: number, y1: number, x2: number, y2: number, type: "external" | "internal") => {
    const [ax, ay, bx2, by2] = x1 < x2 || (x1 === x2 && y1 < y2)
      ? [x1, y1, x2, y2] : [x2, y2, x1, y1];
    const key = `${r2(ax)},${r2(ay)},${r2(bx2)},${r2(by2)}`;
    const existing = map.get(key);
    if (existing) { map.set(key, { ...existing, type: "internal" }); }
    else { map.set(key, { x1: r2(ax), y1: r2(ay), x2: r2(bx2), y2: r2(by2), type }); }
  };

  for (const r of rooms) {
    if (r.floor !== 1) continue;
    const ex = r2(r.x + r.width);
    const ey = r2(r.y + r.height);
    addEdge(r.x, r.y,  ex,  r.y,  Math.abs(r.y - by)          < 0.05 ? "external" : "internal");
    addEdge(r.x, ey,   ex,  ey,   Math.abs(ey - (by + bd))     < 0.05 ? "external" : "internal");
    addEdge(r.x, r.y,  r.x, ey,   Math.abs(r.x - bx)           < 0.05 ? "external" : "internal");
    addEdge(ex,  r.y,  ex,  ey,   Math.abs(ex - (bx + bw))     < 0.05 ? "external" : "internal");
  }

  return [...map.values()];
}

// ─── Bedroom Zone Placer ────────────────────────────────────────────────────
// Places N bedrooms left-to-right, then fills remaining width with contextual
// utility rooms (walk-in closet, study, balcony) rather than one giant room.

function placeBedZone(
  bx: number, y: number, bw: number, h: number, floor: number,
  count: number,
  labels: [string, string][],
  rooms: LayoutRoom[], doors: DoorSwing[],
): void {
  let x = bx;

  // Place primary bedrooms
  for (let i = 0; i < count; i++) {
    const [type, name] = labels[i] ?? ["bedroom", `Bedroom ${i + 1}`];
    const idx = rooms.length;
    rooms.push(makeRoom(type, name, x, y, TGT_BED_W, h, floor, "private"));
    doors.push({ cx: r2(x + TGT_BED_W * 0.5), cy: y, width: 0.9, wall: "N", roomIdx: idx });
    x = r2(x + TGT_BED_W + WT);
  }

  // Fill remaining width with contextually appropriate utility rooms.
  // Each fill caps at its targetW except the last item, which absorbs all
  // remaining space so the building always spans the full buildable width.
  const fills: Array<[string, string, number]> = [
    ["walk_in_closet", "Walk-in Closet",   3.5],
    ["ensuite_bath",   "Ensuite Bathroom",  2.5],
    ["study",          "Study Room",        4.5],
    ["dressing",       "Dressing Room",     3.0],
    ["balcony",        "Balcony/Terrace",   3.5],
    ["open_terrace",   "Open Terrace",     99.0], // always last; absorbs all remaining
  ];

  for (let fi = 0; fi < fills.length; fi++) {
    const rem = r2((bx + bw) - x);
    if (rem < 1.5) break;
    const [type, rawName, tgt] = fills[fi];
    const isLastFill = fi === fills.length - 1;
    const name = floor > 1 ? `${rawName} (F${floor})` : rawName;
    const w    = isLastFill ? rem : r2(Math.min(rem, tgt));
    const idx  = rooms.length;
    rooms.push(makeRoom(type, name, x, y, w, h, floor, "private"));
    doors.push({ cx: r2(x + w * 0.5), cy: y, width: 0.75, wall: "N", roomIdx: idx });
    x = r2(x + w + WT);
  }
}

// ─── Ground Floor Layout ───────────────────────────────────────────────────

function layoutGroundFloor(
  bx: number, by: number, bw: number, bd: number,
  floors: number, numBeds: number,
  rooms: LayoutRoom[], stairs: Staircase[], doors: DoorSwing[],
): { stairX: number; stairY: number; svcZoneY: number } {
  let y = by;

  // ── 1. Entry Porch — full buildable width ─────────────────────────────────
  rooms.push(makeRoom("porch", "Entry Porch", bx, y, bw, PORCH_D, 1, "porch"));
  y = r2(y + PORCH_D + WT);

  // ── 2. Public Zone ────────────────────────────────────────────────────────
  // Build room list based on available width.
  // Rooms are added left-to-right; last room fills remaining width.
  const pubSpecs: RoomSpec[] = [
    { type: "living_room", name: "Living Room",   targetW: TGT_LIVING_W, minW: MIN_LIVING_W, zone: "public", doorWall: "N", doorW: 1.0 },
    { type: "dining_room", name: "Dining Room",   targetW: TGT_DINING_W, minW: MIN_DINING_W, zone: "public", doorWall: "W", doorW: 1.2 },
  ];

  // Add Family Room if width allows (>= 14 m buildable width)
  if (bw >= 14) {
    pubSpecs.push({ type: "family_room", name: "Family Room", targetW: TGT_FAMILY_W, minW: 2.8, zone: "public", doorWall: "W", doorW: 1.0 });
  }
  // Add Puja Room if very wide (>= 22 m)
  if (bw >= 22) {
    pubSpecs.push({ type: "puja_room", name: "Puja Room", targetW: TGT_PUJA_W, minW: 1.5, zone: "public", doorWall: "N", doorW: 0.75 });
  }
  // Fill room: foyer/drawing room / additional bedroom nook
  const pubFillName = bw >= 20 ? "Drawing Room" : bw >= 12 ? "Entrance Foyer" : "Foyer";
  pubSpecs.push({ type: "foyer", name: pubFillName, targetW: 3.0, minW: 1.2, zone: "public", doorWall: "N" });

  placeZoneRooms(pubSpecs, bx, y, PUB_H, 1, bw, rooms, doors);
  y = r2(y + PUB_H + WT);
  const svcZoneY = y;

  // ── 3. Service Zone ───────────────────────────────────────────────────────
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

  // Build service room list starting after staircase
  const stairGap = hasStairs ? STAIR_W + WT : 0;
  const svcBx    = r2(bx + stairGap);
  const svcW     = r2(bw - stairGap);

  const bathCount = bw >= 16 ? 2 : 1;
  const svcSpecs: RoomSpec[] = [
    { type: "kitchen",  name: "Kitchen",       targetW: TGT_KITCHEN_W, minW: MIN_KITCHEN_W, zone: "service", doorWall: "N" },
    { type: "utility",  name: "Utility Room",  targetW: TGT_UTILITY_W, minW: 1.8,           zone: "service", doorWall: "N" },
    ...Array.from({ length: bathCount }, (_, i): RoomSpec => ({
      type: "bathroom", name: i === 0 ? "Toilet/Bath" : "Bathroom 2",
      targetW: TGT_BATH_W, minW: MIN_BATH_W, zone: "service", doorWall: "W", doorW: 0.75,
    })),
    { type: "servant_room", name: "Servant Room", targetW: TGT_SERVANT_W, minW: 2.0, zone: "service", doorWall: "N" },
  ];
  // Fill: garage / car parking on remaining width
  const svcFillName = svcW >= 20 ? "Car Park / Garage" : svcW >= 14 ? "Garage" : "Store";
  svcSpecs.push({ type: "garage", name: svcFillName, targetW: 4.0, minW: 1.2, zone: "service", doorWall: "S" });

  placeZoneRooms(svcSpecs, svcBx, y, SVC_H, 1, svcW, rooms, doors);
  y = r2(y + SVC_H + WT);

  // ── 4. Private Zone: Bedrooms + fill across full width ───────────────────
  const privH = r2(clamp(bd - (y - by), MIN_BED_H, PRIV_H));
  if (privH < MIN_BED_H) {
    return { stairX, stairY, svcZoneY };
  }

  const bedsOnF1 = Math.max(1, Math.min(numBeds, floors > 1 ? Math.ceil(numBeds / 2) : numBeds));
  placeBedZone(bx, y, bw, privH, 1, bedsOnF1, [
    ["master_bedroom", "Master Bedroom"],
    ["bedroom",        "Bedroom 2"],
    ["bedroom",        "Bedroom 3"],
    ["bedroom",        "Bedroom 4"],
  ], rooms, doors);

  return { stairX, stairY, svcZoneY };
}

// ─── Upper Floor Layout ────────────────────────────────────────────────────
// bedsThisFloor = exact number of bedrooms to place on this floor (pre-computed by runLayout)

function layoutUpperFloor(
  floor: number,
  bx: number, by: number, bw: number, bd: number,
  stairX: number, stairY: number,
  svcZoneY: number,
  bedsThisFloor: number,
  firstBedNumber: number,   // the ordinal label of the first bedroom on this floor
  rooms: LayoutRoom[], doors: DoorSwing[],
) {
  // Staircase landing at same XY as GF staircase
  rooms.push(makeRoom("staircase", "Staircase", stairX, stairY, STAIR_W, STAIR_D, floor, "stair"));

  // Upper bathroom(s) aligned with GF service zone
  const bathCount = bw >= 16 ? 2 : 1;
  const bathW = r2(clamp(bw * 0.10, MIN_BATH_W, 2.5));
  for (let b = 0; b < bathCount; b++) {
    const bx2   = r2(bx + bw - bathW * (b + 1) - WT * b);
    const label = b === 0 ? `Bathroom (F${floor})` : `Ensuite (F${floor})`;
    const idx   = rooms.length;
    rooms.push(makeRoom("bathroom", label, bx2, svcZoneY, bathW, SVC_H, floor, "service"));
    doors.push({ cx: bx2, cy: r2(svcZoneY + SVC_H * 0.4), width: 0.75, wall: "W", roomIdx: idx });
  }

  // Upper bedrooms — use correct count and ordinal labels
  const privY = r2(svcZoneY + SVC_H + WT);
  const privH = r2(clamp(r2(by + bd) - privY, MIN_BED_H, PRIV_H));
  if (privH < MIN_BED_H) return;

  // Build labels: first bedroom is "Master Bed (F2)" or just numbered
  const bedLabels: [string, string][] = Array.from({ length: bedsThisFloor }, (_, i): [string, string] => {
    const n = firstBedNumber + i;
    if (floor === 2 && i === 0) return ["master_bedroom", "Master Bed (F2)"];
    return ["bedroom", `Bedroom ${n}`];
  });

  placeBedZone(bx, privY, bw, privH, floor, bedsThisFloor, bedLabels, rooms, doors);
}

// ─── Main Export ───────────────────────────────────────────────────────────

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

  const rooms: LayoutRoom[] = [];
  const walls: WallSegment[] = [];
  const stairs: Staircase[] = [];
  const doors: DoorSwing[] = [];

  const { stairX, stairY, svcZoneY } = layoutGroundFloor(
    bx, by, bw, bd, floors, numBeds, rooms, stairs, doors,
  );

  // Correct bedroom distribution across floors:
  // GF gets ceil(numBeds/2); remaining distributed evenly across upper floors.
  const bedsOnF1   = Math.max(1, Math.min(numBeds, floors > 1 ? Math.ceil(numBeds / 2) : numBeds));
  const bedsOnUpper = Math.max(0, numBeds - bedsOnF1);
  const upperFloorCount = floors - 1;

  let bedNumberCursor = bedsOnF1 + 1; // ordinal of next bedroom to label
  for (let f = 2; f <= floors; f++) {
    const isLastUpper   = f === floors;
    const bedsRemaining = numBeds - (bedNumberCursor - 1);
    const floorsLeft    = floors - f + 1;
    const bedsThisFloor = isLastUpper
      ? Math.max(1, bedsRemaining)
      : Math.max(1, Math.ceil(bedsOnUpper / upperFloorCount));
    void floorsLeft; // future: distribute more evenly for G+2+
    layoutUpperFloor(f, bx, by, bw, bd, stairX, stairY, svcZoneY, bedsThisFloor, bedNumberCursor, rooms, doors);
    bedNumberCursor += bedsThisFloor;
  }

  const wallSegs = generateWalls(rooms, bx, by, bw, bd);
  walls.push(...wallSegs);

  return {
    rooms,
    walls,
    stairs,
    doors,
    buildableZone: { x: bx, y: by, width: bw, height: bd },
  };
}
