/**
 * Architectural Layout Engine v6 — Proportional Composition Engine
 *
 * Core change over v5: ALL zones and rooms scale proportionally with the
 * buildable area. Fixed-size constants caused massive dead space on large plots.
 *
 * Pipeline:
 *   Prompt → zones (% of bd) → rooms (% of bw) → stair core (central) →
 *   parking (forecourt) → upper floor (balcony + family lounge + master) →
 *   walls → windows → adjacency
 *
 * Zone layout (top = front/road for north-facing):
 *   FORE  13% — parking + foyer + puja + powder toilet
 *   PUB   30% — living + dining + guest/family room
 *   SVC   22% — [utility+bath] | staircase(central) | [servant] | kitchen(SE)
 *   HALL   6% — circulation corridor / landing
 *   PRIV  29% — master bedroom + bedrooms + bath + closet  (fills remainder)
 */

const WT = 0.23; // 230 mm masonry wall

// ─── Zone depth fractions (sum to 1.0) ────────────────────────────────────────
const FORE_F = 0.13;
const PUB_F  = 0.30;
const SVC_F  = 0.22;
const HALL_F = 0.06;
// PRIV fills remainder (≈ 0.29)

// ─── Room width fractions within buildable width ───────────────────────────────
const PARKING_WF = 0.38; // car parking (right side of forecourt)
const FOYER_WF   = 0.28; // entrance foyer (left side of forecourt)
// puja  ≈ 0.10 (conditional), powder = fill

const LIVING_WF  = 0.42; // living room
const DINING_WF  = 0.25; // dining room
// guest/family = fill

const KITCHEN_WF = 0.22; // kitchen (SE corner, vastu)
const STAIR_POS  = 0.40; // staircase left-edge at 40% of bw from left
const STAIR_WF   = 0.15; // staircase width fraction
// left of stair: utility + bath
// right of stair: servant (fill)

const MASTER_WF  = 0.38; // master bedroom (SW, vastu)
const BED_WF     = 0.27; // regular bedroom width fraction

// ─── Public types ─────────────────────────────────────────────────────────────

export type RoomZone =
  | "porch"
  | "parking"
  | "public"
  | "service"
  | "private"
  | "stair"
  | "corridor";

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

const r2    = (n: number) => Math.round(n * 100) / 100;
const r1    = (n: number) => Math.round(n * 10)  / 10;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

function room(
  type: string, name: string,
  x: number, y: number, w: number, h: number,
  floor: number, zone: RoomZone,
): LayoutRoom {
  return {
    type, name,
    x: r2(x), y: r2(y),
    width: r2(w), height: r2(h),
    floor, area: r1(r2(w) * r2(h)), zone,
  };
}

function door(
  doors: DoorSwing[],
  cx: number, cy: number,
  width: number, wall: "N" | "S" | "E" | "W",
  roomIdx: number,
) {
  doors.push({ cx: r2(cx), cy: r2(cy), width, wall, roomIdx });
}

// ─── Zone 0: Forecourt ────────────────────────────────────────────────────────
// Front strip: Entrance Foyer | Puja Room | Powder Toilet | Car Parking
// (for north-facing: parking on right/east side per vastu/driveway logic)

function placeForecourt(
  bx: number, by: number, bw: number, fH: number,
  rooms: LayoutRoom[], doors: DoorSwing[],
): void {
  // Parking — right side of forecourt (driveway from road)
  const parkW = r2(Math.max(3.0, bw * PARKING_WF));
  const parkX = r2(bx + bw - parkW);
  rooms.push(room("parking", "Car Parking", parkX, by, parkW, fH, 1, "parking"));

  // Entry foyer — left-of-center (front main entrance)
  const foyerW = r2(Math.max(1.8, bw * FOYER_WF));
  const fIdx   = rooms.length;
  rooms.push(room("foyer", "Entrance Foyer", bx, by, foyerW, fH, 1, "porch"));
  door(doors, r2(bx + foyerW * 0.5), by, 1.1, "N", fIdx);

  // Puja Room — NE corner (between foyer and powder/parking), conditional on width
  const pujaW = bw >= 9 ? r2(clamp(bw * 0.10, 1.5, 2.5)) : 0;
  if (pujaW > 0) {
    const pujaX = r2(bx + foyerW + WT);
    const pIdx  = rooms.length;
    rooms.push(room("puja_room", "Puja Room", pujaX, by, pujaW, fH, 1, "public"));
    door(doors, r2(pujaX + pujaW * 0.5), r2(by + fH), 0.75, "S", pIdx);
  }

  // Powder Toilet — fills gap between foyer/puja and parking
  const takenW  = foyerW + (pujaW > 0 ? pujaW + WT : 0);
  const powderX = r2(bx + takenW + WT);
  const powderW = r2(parkX - powderX - WT);
  if (powderW >= 1.0) {
    const pwIdx = rooms.length;
    rooms.push(room("bathroom", "Powder Toilet", powderX, by, powderW, fH, 1, "service"));
    door(doors, powderX, r2(by + fH * 0.45), 0.75, "W", pwIdx);
  }
}

// ─── Zone 1: Public ───────────────────────────────────────────────────────────
// Ground: Living Room | Dining Room | Guest Bedroom / Family Room (fill)
// Upper:  Family Lounge (left) | Master Bedroom (right)

function placePublicZone(
  bx: number, y: number, bw: number, pH: number,
  floor: number, isUpper: boolean, numBeds: number,
  rooms: LayoutRoom[], doors: DoorSwing[],
): void {
  if (isUpper) {
    // Family Lounge (left) + Master Bedroom (right)
    const loungeW = r2(Math.max(3.0, bw * 0.48));
    const masterW = r2(bw - loungeW - WT);

    const lIdx = rooms.length;
    rooms.push(room("family_room", `Family Lounge (F${floor})`, bx, y, loungeW, pH, floor, "public"));
    door(doors, bx, r2(y + pH * 0.4), 1.0, "W", lIdx);

    if (masterW >= 2.5) {
      const mIdx = rooms.length;
      rooms.push(room("master_bedroom", `Master Bedroom (F${floor})`, r2(bx + loungeW + WT), y, masterW, pH, floor, "private"));
      door(doors, r2(bx + loungeW + WT + masterW * 0.5), r2(y + pH), 0.9, "S", mIdx);
    }
    return;
  }

  // Ground floor
  const livingW = r2(Math.max(3.0, bw * LIVING_WF));
  const diningW = r2(Math.max(2.0, bw * DINING_WF));
  const rightW  = r2(bw - livingW - diningW - 2 * WT);

  const lIdx = rooms.length;
  rooms.push(room("living_room", "Living Room", bx, y, livingW, pH, floor, "public"));
  door(doors, bx, r2(y + pH * 0.35), 1.0, "W", lIdx);

  const dIdx = rooms.length;
  rooms.push(room("dining_room", "Dining Room", r2(bx + livingW + WT), y, diningW, pH, floor, "public"));
  door(doors, r2(bx + livingW + WT + diningW * 0.5), r2(y + pH), 0.9, "S", dIdx);

  if (rightW >= 2.4) {
    const gName = numBeds >= 3 ? "Guest Bedroom" : "Family Room";
    const gType = numBeds >= 3 ? "bedroom" : "family_room";
    const gX    = r2(bx + livingW + diningW + 2 * WT);
    const gW    = r2(bx + bw - gX); // fills to right edge
    const gIdx  = rooms.length;
    rooms.push(room(gType, gName, gX, y, gW, pH, floor, "public"));
    door(doors, r2(gX + gW * 0.5), r2(y + pH), 0.9, "S", gIdx);
  }
}

// ─── Zone 2: Service ──────────────────────────────────────────────────────────
// [Utility + Bath] | STAIRCASE (central) | [Servant/Study fill] | Kitchen (SE)

function placeServiceZone(
  bx: number, y: number, bw: number, sH: number,
  floor: number, isUpper: boolean,
  stairX: number, stairW: number,
  stairs: Staircase[], rooms: LayoutRoom[], doors: DoorSwing[],
): void {
  // Kitchen pinned to SE corner (vastu)
  const kitchW = r2(Math.max(2.0, bw * KITCHEN_WF));
  const kitchX = r2(bx + bw - kitchW);

  // ── Left of staircase: Utility + Bath ──────────────────────────────────────
  const leftW  = r2(stairX - bx - WT);

  if (isUpper) {
    // Upper floor: Attached Bath + Dressing/Study
    const bathW  = r2(clamp(leftW * 0.50, 1.2, 3.0));
    const dresW  = r2(leftW - bathW - WT);
    if (bathW >= 1.2) {
      const bIdx = rooms.length;
      rooms.push(room("bathroom", `Attached Bath (F${floor})`, bx, y, bathW, sH, floor, "service"));
      door(doors, r2(bx + bathW * 0.5), y, 0.75, "N", bIdx);
    }
    if (dresW >= 1.3) {
      const dIdx = rooms.length;
      rooms.push(room("study", `Dressing Room (F${floor})`, r2(bx + bathW + WT), y, dresW, sH, floor, "service"));
      door(doors, r2(bx + bathW + WT), r2(y + sH * 0.4), 0.75, "W", dIdx);
    }
  } else {
    // Ground floor: Utility + Bathroom
    const utilW = r2(clamp(leftW * 0.55, 1.5, 4.5));
    const bathW = r2(leftW - utilW - WT);
    if (utilW >= 1.5) {
      const uIdx = rooms.length;
      rooms.push(room("utility", "Utility Room", bx, y, utilW, sH, floor, "service"));
      door(doors, r2(bx + utilW * 0.5), y, 0.8, "N", uIdx);
    }
    if (bathW >= 1.2) {
      const bIdx = rooms.length;
      rooms.push(room("bathroom", "Toilet / Bath", r2(bx + utilW + WT), y, bathW, sH, floor, "service"));
      door(doors, r2(bx + utilW + WT), r2(y + sH * 0.4), 0.75, "W", bIdx);
    }
  }

  // ── Staircase (central) ────────────────────────────────────────────────────
  rooms.push(room("staircase", isUpper ? `Staircase (F${floor})` : "Staircase",
    stairX, y, stairW, sH, floor, "stair"));

  // ── Right of staircase: Servant/Study fill ─────────────────────────────────
  const rightStart  = r2(stairX + stairW + WT);
  const servantW    = r2(kitchX - rightStart - WT);
  if (servantW >= 1.5) {
    const svName = isUpper ? `Study Room (F${floor})` : "Servant Room";
    const svIdx  = rooms.length;
    rooms.push(room("servant_room", svName, rightStart, y, servantW, sH, floor, "service"));
    door(doors, r2(rightStart + servantW * 0.5), r2(y + sH), 0.8, "S", svIdx);
  }

  // ── Kitchen (SE corner) — ground floor only; upper floor gets WC/Powder ────
  if (!isUpper) {
    const kIdx = rooms.length;
    rooms.push(room("kitchen", "Kitchen", kitchX, y, kitchW, sH, floor, "service"));
    door(doors, r2(kitchX + kitchW * 0.5), y, 0.9, "N", kIdx);
  } else {
    const prIdx = rooms.length;
    rooms.push(room("bathroom", `WC / Powder Room (F${floor})`, kitchX, y, kitchW, sH, floor, "service"));
    door(doors, r2(kitchX + kitchW * 0.5), y, 0.75, "N", prIdx);
  }
}

// ─── Zone 3: Hallway ──────────────────────────────────────────────────────────

function placeHallway(
  bx: number, y: number, bw: number, hH: number,
  floor: number, isUpper: boolean,
  rooms: LayoutRoom[],
  circulationNodes: CirculationNode[],
): void {
  const label = isUpper ? `Landing (F${floor})` : "Hallway / Corridor";
  rooms.push(room("corridor", label, bx, y, bw, hH, floor, "corridor"));
  circulationNodes.push({
    x: r2(bx + bw * 0.5), y: r2(y + hH * 0.5),
    floor,
    type: isUpper ? "landing" : "hallway",
  });
}

// ─── Zone 4: Private ──────────────────────────────────────────────────────────
// Ground: Master (SW) | Bedrooms | Master Bath | Walk-in Closet (fill)
// Upper:  Bedrooms | Attached Bath | Rear Balcony/Terrace (fill)

function placePrivateZone(
  bx: number, y: number, bw: number, pH: number,
  floor: number, isUpper: boolean,
  numBedsHere: number,
  firstBedNumber: number,
  rooms: LayoutRoom[], doors: DoorSwing[],
): void {
  let x = bx;

  if (!isUpper) {
    // Master Bedroom (SW corner — leftmost, vastu south-west)
    const mW   = r2(Math.max(2.8, bw * MASTER_WF));
    const mIdx = rooms.length;
    rooms.push(room("master_bedroom", "Master Bedroom", x, y, mW, pH, floor, "private"));
    door(doors, r2(x + mW * 0.5), y, 0.9, "N", mIdx);
    x = r2(x + mW + WT);

    // Additional ground-floor bedrooms
    for (let i = 1; i < numBedsHere; i++) {
      const bW   = r2(Math.max(2.5, bw * BED_WF));
      const rem  = r2(bx + bw - x);
      if (rem < bW + 1.5) break;
      const bIdx = rooms.length;
      rooms.push(room("bedroom", `Bedroom ${firstBedNumber + i}`, x, y, bW, pH, floor, "private"));
      door(doors, r2(x + bW * 0.5), y, 0.9, "N", bIdx);
      x = r2(x + bW + WT);
    }

    // Master Bath
    const mbW = r2(Math.max(1.2, bw * 0.12));
    const rem1 = r2(bx + bw - x);
    if (rem1 >= mbW + 1.0) {
      const mbIdx = rooms.length;
      rooms.push(room("bathroom", "Master Bath", x, y, mbW, pH, floor, "service"));
      door(doors, x, r2(y + pH * 0.4), 0.75, "W", mbIdx);
      x = r2(x + mbW + WT);
    }

    // Walk-in Closet / fill
    const closetW = r2(bx + bw - x);
    if (closetW >= 1.5) {
      rooms.push(room("walk_in_closet", "Walk-in Closet", x, y, closetW, pH, floor, "private"));
    }
    return;
  }

  // Upper floor private zone: Bedrooms + Attached Bath + Rear Balcony/Terrace
  for (let i = 0; i < numBedsHere; i++) {
    const bW   = r2(Math.max(2.5, bw * BED_WF));
    const rem  = r2(bx + bw - x);
    if (rem < bW + 1.5) break;
    const n    = firstBedNumber + i;
    const bIdx = rooms.length;
    rooms.push(room("bedroom", `Bedroom ${n} (F${floor})`, x, y, bW, pH, floor, "private"));
    door(doors, r2(x + bW * 0.5), y, 0.9, "N", bIdx);
    x = r2(x + bW + WT);
  }

  // Attached bathroom for upper bedrooms
  const ubW = r2(Math.max(1.2, bw * 0.12));
  const rem2 = r2(bx + bw - x);
  if (rem2 >= ubW + 1.0) {
    const ubIdx = rooms.length;
    rooms.push(room("bathroom", `Bathroom (F${floor})`, x, y, ubW, pH, floor, "service"));
    door(doors, x, r2(y + pH * 0.4), 0.75, "W", ubIdx);
    x = r2(x + ubW + WT);
  }

  // Rear Balcony / Open Terrace (fill)
  const terrW = r2(bx + bw - x);
  if (terrW >= 1.5) {
    rooms.push(room("balcony", `Open Terrace (F${floor})`, x, y, terrW, pH, floor, "porch"));
  }
}

// ─── Wall Generation ──────────────────────────────────────────────────────────

function generateWalls(
  rooms: LayoutRoom[],
  bx: number, by: number, bw: number, bd: number,
): WallSegment[] {
  const map    = new Map<string, WallSegment>();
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
    addEdge(r.x, r.y,  ex,  r.y,  Math.abs(r.y - by)        < 0.05 ? "external" : "internal");
    addEdge(r.x, ey,   ex,  ey,   Math.abs(ey - (by + bd))   < 0.05 ? "external" : "internal");
    addEdge(r.x, r.y,  r.x, ey,   Math.abs(r.x - bx)         < 0.05 ? "external" : "internal");
    addEdge(ex,  r.y,  ex,  ey,   Math.abs(ex - (bx + bw))   < 0.05 ? "external" : "internal");
  }
  return [...map.values()];
}

// ─── Window Generation ────────────────────────────────────────────────────────

function generateWindows(
  rooms: LayoutRoom[],
  bz: { x: number; y: number; width: number; height: number },
): WindowOpening[] {
  const SNAP  = 0.15;
  const INSET = 0.15;
  const wins: WindowOpening[] = [];

  for (const r of rooms) {
    if (r.zone === "stair" || r.type === "corridor" || r.type === "parking") continue;
    const rR  = r.x + r.width;
    const rB  = r.y + r.height;
    const bR  = bz.x + bz.width;
    const bB  = bz.y + bz.height;

    if (Math.abs(r.y  - bz.y) < SNAP) wins.push({ x1: r.x + r.width * INSET, y1: r.y,  x2: r.x + r.width * (1 - INSET), y2: r.y,  wall: "N", floor: r.floor });
    if (Math.abs(rB   - bB)   < SNAP) wins.push({ x1: r.x + r.width * INSET, y1: rB,   x2: r.x + r.width * (1 - INSET), y2: rB,   wall: "S", floor: r.floor });
    if (Math.abs(r.x  - bz.x) < SNAP) wins.push({ x1: r.x, y1: r.y + r.height * INSET,  x2: r.x, y2: r.y + r.height * (1 - INSET),  wall: "W", floor: r.floor });
    if (Math.abs(rR   - bR)   < SNAP) wins.push({ x1: rR,  y1: r.y + r.height * INSET,  x2: rR,  y2: r.y + r.height * (1 - INSET),  wall: "E", floor: r.floor });
  }
  return wins;
}

// ─── Adjacency Graph ──────────────────────────────────────────────────────────

function buildAdjacencyGraph(rooms: LayoutRoom[]): AdjacencyEdge[] {
  const SNAP  = 0.30;
  const edges: AdjacencyEdge[] = [];

  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const a = rooms[i]; const b = rooms[j];
      if (a.floor !== b.floor) continue;
      const aR   = a.x + a.width;   const aB  = a.y + a.height;
      const bR   = b.x + b.width;   const bB  = b.y + b.height;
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

// ─── Main export ──────────────────────────────────────────────────────────────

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
  const isDuplex = floors > 1;

  const bx = setbackSide;
  const by = setbackFront;
  const bw = r2(plotW - setbackSide * 2);
  const bd = r2(plotD - setbackFront - setbackRear);

  // ── Proportional zone depths (no fixed constants — scales with plot) ────────
  const foreH = r2(clamp(bd * FORE_F, 1.5, 4.0));
  const pubH  = r2(clamp(bd * PUB_F,  3.0, 9.0));
  const svcH  = r2(clamp(bd * SVC_F,  2.5, 7.0));
  const hallH = r2(clamp(bd * HALL_F, 1.0, 2.0));
  const usedD = foreH + pubH + svcH + hallH + 4 * WT;
  const privH = r2(Math.max(2.5, bd - usedD)); // fills remainder = zero dead space

  // ── Central staircase position ────────────────────────────────────────────
  const stairW = r2(Math.max(1.35, bw * STAIR_WF));
  const stairX = r2(bx + clamp(bw * STAIR_POS, 3.0, bw - stairW - 4.0));

  // Zone Y coordinates
  const foreY  = by;
  const pubY   = r2(foreY  + foreH  + WT);
  const svcY   = r2(pubY   + pubH   + WT);
  const hallY  = r2(svcY   + svcH   + WT);
  const privY  = r2(hallY  + hallH  + WT);

  const rooms:            LayoutRoom[]     = [];
  const walls:            WallSegment[]    = [];
  const stairs:           Staircase[]      = [];
  const doors:            DoorSwing[]      = [];
  const circulationNodes: CirculationNode[] = [];

  // ── Staircase structure (shared across floors) ────────────────────────────
  if (isDuplex) {
    stairs.push({
      x: stairX, y: svcY, width: stairW, height: svcH,
      connectsFloors: Array.from({ length: floors }, (_, i) => i + 1),
    });
  }

  circulationNodes.push({ x: r2(bx + bw * 0.5), y: foreY, floor: 1, type: "entry" });

  // ═════════════════════════════════════════════════════════════════════════
  // GROUND FLOOR
  // ═════════════════════════════════════════════════════════════════════════

  placeForecourt(bx, foreY, bw, foreH, rooms, doors);
  placePublicZone(bx, pubY, bw, pubH, 1, false, numBeds, rooms, doors);
  placeServiceZone(bx, svcY, bw, svcH, 1, false, stairX, stairW, stairs, rooms, doors);
  placeHallway(bx, hallY, bw, hallH, 1, false, rooms, circulationNodes);

  // Bedroom distribution for ground floor private zone
  // - isDuplex: master is on upper floor; GF private gets extra beds for 4BHK+
  // - single: all beds in GF private zone
  const bedsInGFPrivate = isDuplex
    ? Math.max(0, Math.floor(numBeds / 2) - 1) // 3BHK→0, 4BHK→1, 5BHK→1
    : numBeds;

  if (!isDuplex || bedsInGFPrivate > 0) {
    placePrivateZone(bx, privY, bw, privH, 1, false, bedsInGFPrivate, 1, rooms, doors);
  } else {
    // GF private zone becomes puja / open terrace for basic duplex
    rooms.push(room("porch", "Open Terrace / Garden", bx, privY, bw, privH, 1, "porch"));
  }

  // ═════════════════════════════════════════════════════════════════════════
  // UPPER FLOORS
  // ═════════════════════════════════════════════════════════════════════════

  for (let f = 2; f <= floors; f++) {
    // Front balcony (faces road — street-facing elevation)
    const balW  = r2(clamp(bw * 0.60, 3.0, bw));
    const terrW = r2(bw - balW - WT);
    rooms.push(room("balcony", `Front Balcony (F${f})`, bx, foreY, balW, foreH, f, "porch"));
    if (terrW >= 1.5) {
      rooms.push(room("open_terrace", `Open Terrace (F${f})`, r2(bx + balW + WT), foreY, terrW, foreH, f, "porch"));
    }

    // Public zone: Family Lounge + Master Bedroom
    placePublicZone(bx, pubY, bw, pubH, f, true, numBeds, rooms, doors);

    // Service zone: Attached Baths + Staircase + Study + Kitchen
    placeServiceZone(bx, svcY, bw, svcH, f, true, stairX, stairW, stairs, rooms, doors);
    circulationNodes.push({ x: r2(stairX + stairW * 0.5), y: r2(svcY + svcH * 0.5), floor: f, type: "stairhead" });

    // Landing
    placeHallway(bx, hallY, bw, hallH, f, true, rooms, circulationNodes);

    // Upper private zone: remaining bedrooms + bath + rear terrace
    // numBeds - 1 (guest in GF public) - bedsInGFPrivate - 1 (master in UF public)
    const bedsUFPrivate = Math.max(0, numBeds - (numBeds >= 3 ? 1 : 0) - bedsInGFPrivate - 1);
    const firstBedNum   = bedsInGFPrivate > 0 ? bedsInGFPrivate + 2 : 2;
    placePrivateZone(bx, privY, bw, privH, f, true, bedsUFPrivate, firstBedNum, rooms, doors);
  }

  // ── Walls, windows, adjacency ──────────────────────────────────────────────
  const wallSegs   = generateWalls(rooms, bx, by, bw, bd);
  walls.push(...wallSegs);

  const windows      = generateWindows(rooms, { x: bx, y: by, width: bw, height: bd });
  const adjacencyGraph = buildAdjacencyGraph(rooms);

  return {
    rooms, walls, stairs, doors, windows,
    buildableZone: { x: bx, y: by, width: bw, height: bd },
    adjacencyGraph, circulationNodes,
  };
}
