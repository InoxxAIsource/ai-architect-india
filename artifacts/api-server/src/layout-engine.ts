/**
 * Architectural Layout Engine v8 — Typology-driven, Column-Oriented Layout
 *
 * Key improvements over v7:
 * 1. Overflow-safe zone sizing: zones scale to fit ANY buildable depth (no more rooms outside plot)
 * 2. SE Kitchen column spans public+service zones — breaks horizontal band look
 * 3. Open-plan vs split living/dining based on plot width
 * 4. Dining room offset from living room top edge (staggered)
 * 5. Typology scaling: room sizes proportional to plot, not fixed fractions
 * 6. Staircase only placed on multi-floor buildings
 * 7. Attached baths side-by-side with each bedroom
 *
 * Layout concept (north-facing ground floor):
 *
 *   ┌──────────────────────────────────────────────────┐
 *   │  Foyer │  Car Parking  │  Puja Room  │  Powder   │ ← FORE (foreH)
 *   ├──────────────────────────────┬───────────────────┤
 *   │                              │  Dining (offset)  │
 *   │  Living Room  (full pubH)    ├───────────────────┤ ← PUB (pubH)
 *   │                              │                   │
 *   ├──────────────────────────────┤  Kitchen (SE col) │
 *   │  Utility │ WC │ Stair │ Srvt │  spans pub+svc!   │ ← SVC (svcH)
 *   ├──────────────────────────────┴───────────────────┤
 *   │  Hallway / Corridor (full width)                 │ ← HALL (hallH)
 *   ├──────────────────────────────────────────────────┤
 *   │  Master Bed+Bath  │  Bed 2+Bath  │  Terrace      │ ← PRIV (privH)
 *   └──────────────────────────────────────────────────┘
 *                                          SOUTH/REAR
 *
 * Column widths: Living=62%westW, Kitchen(SE)=26%bw, Stair=15%westW
 * Kitchen height: pubH×extension + svcH ≈ 3–4.5m (real Indian kitchen depth)
 */

const WT = 0.23; // 230 mm masonry wall

// ─── Width fractions within buildable width ────────────────────────────────────
const PARKING_WF = 0.38;
const FOYER_WF   = 0.27;
const LIVING_WF  = 0.62;  // fraction of WEST column for living room
const SE_COL_WF  = 0.26;  // SE kitchen column fraction of total bw
const STAIR_WF   = 0.16;  // fraction of west column for staircase
const MASTER_WF  = 0.42;  // master bedroom fraction of bw
const BED_WF     = 0.28;  // standard bedroom fraction of bw

// ─── Ideal zone depths in metres (12BHK baseline, scales with plot) ────────────
const IDEAL_FORE = 2.0;
const IDEAL_PUB  = 3.5;
const IDEAL_SVC  = 2.8;
const IDEAL_HALL = 1.0;
const IDEAL_PRIV = 3.2;
const IDEAL_TOTAL = IDEAL_FORE + IDEAL_PUB + IDEAL_SVC + IDEAL_HALL + IDEAL_PRIV; // 12.5m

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
  floor: number;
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
  hallways: LayoutRoom[];
  stairs: Staircase[];
  doors: DoorSwing[];
  windows: WindowOpening[];
  buildableZone: { x: number; y: number; width: number; height: number };
  adjacencyGraph: AdjacencyEdge[];
  circulationNodes: CirculationNode[];
}

// ─── Typology config ──────────────────────────────────────────────────────────

export type TypologyKey = "1bhk" | "2bhk" | "3bhk" | "4bhk" | "villa" | "duplex";

export interface TypologyConfig {
  label: string;
  minBedrooms: number;
  maxBedrooms: number;
  minFloors: number;
  description: string;
}

export const TYPOLOGY_CONFIGS: Record<TypologyKey, TypologyConfig> = {
  "1bhk":   { label: "1 BHK",   minBedrooms: 1, maxBedrooms: 1, minFloors: 1, description: "Compact 1-bedroom unit" },
  "2bhk":   { label: "2 BHK",   minBedrooms: 2, maxBedrooms: 2, minFloors: 1, description: "Standard 2-bedroom home" },
  "3bhk":   { label: "3 BHK",   minBedrooms: 3, maxBedrooms: 3, minFloors: 1, description: "Spacious 3-bedroom home" },
  "4bhk":   { label: "4 BHK",   minBedrooms: 4, maxBedrooms: 4, minFloors: 1, description: "4-bedroom with study" },
  "villa":  { label: "Villa",   minBedrooms: 4, maxBedrooms: 6, minFloors: 2, description: "Multi-floor luxury villa" },
  "duplex": { label: "Duplex",  minBedrooms: 3, maxBedrooms: 5, minFloors: 2, description: "2-floor duplex residence" },
};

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
): void {
  doors.push({ cx: r2(cx), cy: r2(cy), width, wall, roomIdx });
}

// ─── Wall Generation ──────────────────────────────────────────────────────────

function generateWalls(
  rooms: LayoutRoom[],
  bx: number, by: number, bw: number, bd: number,
  floor: number,
): WallSegment[] {
  const map = new Map<string, WallSegment>();
  const addEdge = (x1: number, y1: number, x2: number, y2: number, type: "external" | "internal") => {
    const [ax, ay, bx2, by2] = x1 < x2 || (x1 === x2 && y1 < y2)
      ? [x1, y1, x2, y2] : [x2, y2, x1, y1];
    const key = `${r2(ax)},${r2(ay)},${r2(bx2)},${r2(by2)}`;
    const existing = map.get(key);
    if (existing) { map.set(key, { ...existing, type: "internal" }); }
    else { map.set(key, { x1: r2(ax), y1: r2(ay), x2: r2(bx2), y2: r2(by2), type, floor }); }
  };

  for (const r of rooms) {
    if (r.floor !== floor) continue;
    const ex = r2(r.x + r.width);
    const ey = r2(r.y + r.height);
    addEdge(r.x, r.y,  ex,  r.y,  Math.abs(r.y  - by)       < 0.05 ? "external" : "internal");
    addEdge(r.x, ey,   ex,  ey,   Math.abs(ey   - (by + bd)) < 0.05 ? "external" : "internal");
    addEdge(r.x, r.y,  r.x, ey,   Math.abs(r.x  - bx)        < 0.05 ? "external" : "internal");
    addEdge(ex,  r.y,  ex,  ey,   Math.abs(ex   - (bx + bw)) < 0.05 ? "external" : "internal");
  }
  return [...map.values()];
}

// ─── Window Generation ────────────────────────────────────────────────────────

function generateWindows(
  rooms: LayoutRoom[],
  bz: { x: number; y: number; width: number; height: number },
): WindowOpening[] {
  const SNAP  = 0.20;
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
    if (Math.abs(r.x  - bz.x) < SNAP) wins.push({ x1: r.x, y1: r.y + r.height * INSET, x2: r.x, y2: r.y + r.height * (1 - INSET), wall: "W", floor: r.floor });
    if (Math.abs(rR   - bR)   < SNAP) wins.push({ x1: rR,  y1: r.y + r.height * INSET, x2: rR,  y2: r.y + r.height * (1 - INSET), wall: "E", floor: r.floor });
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
  const numBeds  = params.numBedrooms ?? (floors >= 2 ? 3 : 2);
  const isDuplex = floors > 1;

  // ── Buildable zone ─────────────────────────────────────────────────────────
  const bx = setbackSide;
  const by = setbackFront;
  const bw = r2(plotW - setbackSide * 2);
  const bd = r2(plotD - setbackFront - setbackRear);

  // ── Overflow-safe zone heights ─────────────────────────────────────────────
  // Scale all zones proportionally so they ALWAYS fit within bd.
  // No minimum clamp can exceed the available depth.
  const nWalls   = 4;                         // walls between 5 zones
  const bdUsable = r2(bd - nWalls * WT);      // depth available for rooms
  const rawScale = bdUsable / IDEAL_TOTAL;    // how much to scale ideal depths
  const scale    = Math.min(1.0, rawScale);   // don't expand beyond ideal on large plots

  // Raw proportional heights
  let foreH = r2(IDEAL_FORE * scale);
  let pubH  = r2(IDEAL_PUB  * scale);
  let svcH  = r2(IDEAL_SVC  * scale);
  let hallH = r2(IDEAL_HALL * scale);
  // Private fills the remainder (can be bigger than ideal on large plots)
  let privH = r2(bdUsable - foreH - pubH - svcH - hallH);

  // Minimum corridor width: 1.0 m (BIS NBC requirement)
  // If scaled hallH is below this, recover from privH (which is usually generous).
  const MIN_HALL_H = 1.0;
  if (hallH < MIN_HALL_H) {
    const gain = r2(MIN_HALL_H - hallH);
    hallH = MIN_HALL_H;
    privH = r2(privH - gain);
  }

  // Absolute floor: private zone must be at least 2.0m (squeeze others a bit)
  if (privH < 2.0) {
    const deficit = 2.0 - privH;
    // Shave proportionally from public+service (they're typically largest)
    const totalPS = pubH + svcH;
    pubH  = r2(pubH  - deficit * (pubH  / totalPS));
    svcH  = r2(svcH  - deficit * (svcH  / totalPS));
    privH = r2(bdUsable - foreH - pubH - svcH - hallH);
  }

  // ── Column widths ──────────────────────────────────────────────────────────
  // SE kitchen column on the east side (vastu: kitchen in SE corner)
  const seColW = r2(clamp(bw * SE_COL_WF, 2.2, 4.0));
  const westW  = r2(bw - seColW - WT);      // west side: living + service rooms
  const eastX  = r2(bx + westW + WT);       // left edge of SE column

  // Staircase (only for multi-floor) — centered within west column
  const stairW = r2(clamp(westW * STAIR_WF, 1.35, 2.5));
  const stairX = r2(bx + (westW - stairW) / 2);  // true centre of west strip

  // ── Y coordinates ─────────────────────────────────────────────────────────
  const foreY  = by;
  const pubY   = r2(foreY  + foreH  + WT);
  const svcY   = r2(pubY   + pubH   + WT);
  const hallY  = r2(svcY   + svcH   + WT);
  const privY  = r2(hallY  + hallH  + WT);

  const rooms:             LayoutRoom[]      = [];
  const walls:             WallSegment[]     = [];
  const stairs:            Staircase[]       = [];
  const doors:             DoorSwing[]       = [];
  const circulationNodes:  CirculationNode[] = [];

  // ── Staircase core (shared Y position across all floors) ──────────────────
  if (isDuplex) {
    stairs.push({
      x: stairX, y: svcY, width: stairW, height: svcH,
      connectsFloors: Array.from({ length: floors }, (_, i) => i + 1),
    });
  }

  circulationNodes.push({ x: r2(bx + bw * 0.5), y: foreY, floor: 1, type: "entry" });

  // ═══════════════════════════════════════════════════════════════════════════
  // GROUND FLOOR
  // ═══════════════════════════════════════════════════════════════════════════

  // ── Row 1: Forecourt (parking + foyer + puja + powder toilet) ─────────────
  {
    // Parking — east side of forecourt (driveway from road)
    const parkW = r2(clamp(bw * PARKING_WF, 2.8, 5.0));
    const parkX = r2(bx + bw - parkW);
    rooms.push(room("parking", "Car Parking", parkX, foreY, parkW, foreH, 1, "parking"));

    // Entrance Foyer — main entrance, west side
    const foyerW = r2(clamp(bw * FOYER_WF, 1.8, 3.5));
    const fIdx   = rooms.length;
    rooms.push(room("foyer", "Entrance Foyer", bx, foreY, foyerW, foreH, 1, "porch"));
    door(doors, r2(bx + foyerW * 0.5), foreY, 1.1, "N", fIdx);

    // Puja Room — NE corner (vastu: NE is sacred), only on wider plots
    const pujaW = bw >= 9.0 ? r2(clamp(bw * 0.10, 1.4, 2.5)) : 0;
    if (pujaW > 0) {
      const pujaX = r2(bx + foyerW + WT);
      const pIdx  = rooms.length;
      rooms.push(room("puja_room", "Puja Room", pujaX, foreY, pujaW, foreH, 1, "public"));
      door(doors, r2(pujaX + pujaW * 0.5), r2(foreY + foreH), 0.75, "S", pIdx);
    }

    // Powder Toilet — fills gap between foyer/puja and parking
    const takenW  = foyerW + (pujaW > 0 ? pujaW + WT : 0);
    const powderX = r2(bx + takenW + WT);
    const powderW = r2(parkX - powderX - WT);
    if (powderW >= 1.0) {
      const pwIdx = rooms.length;
      rooms.push(room("bathroom", "Powder Toilet", powderX, foreY, powderW, foreH, 1, "service"));
      door(doors, powderX, r2(foreY + foreH * 0.5), 0.75, "W", pwIdx);
    }
  }

  // ── Kitchen (SE column) — spans pubH extension + svcH ─────────────────────
  // The kitchen is taller than any single zone: it rises from the lower part of
  // the public zone all the way down to the bottom of the service zone.
  // This breaks the horizontal band look and creates the non-uniform column effect.
  const kitchExt = r2(clamp(pubH * 0.50, 1.2, 2.0)); // how far kitchen extends UP into pubZone
  const kitchY   = r2(pubY + pubH - kitchExt);         // kitchen top Y (within public zone)
  const kitchH   = r2(kitchExt + WT + svcH);           // kitchen total height (spans 2 zones)
  {
    const kIdx = rooms.length;
    rooms.push(room("kitchen", "Kitchen", eastX, kitchY, seColW, kitchH, 1, "service"));
    // Main door from corridor (south)
    door(doors, r2(eastX + seColW * 0.5), r2(kitchY + kitchH), 0.9, "S", kIdx);
    // Service window from dining (west wall of kitchen, upper portion)
    door(doors, eastX, r2(kitchY + kitchH * 0.35), 0.8, "W", kIdx);
  }

  // ── Row 2 (West): Public zone — living room (+ dining on wider plots) ───────
  {
    const useOpenPlan = westW < 5.5; // combined living/dining on narrow plots

    if (useOpenPlan) {
      // Small plot: combined open-plan living/dining (full westW × pubH)
      const lIdx = rooms.length;
      rooms.push(room("living_room", "Living / Dining", bx, pubY, westW, pubH, 1, "public"));
      door(doors, bx, r2(pubY + pubH * 0.4), 1.0, "W", lIdx);
    } else {
      // Larger plot: separate living + dining with staggered top edges
      const livingW = r2(westW * LIVING_WF);
      const diningW = r2(westW - livingW - WT);

      // Living Room — full pubH (dominant front room)
      const lIdx = rooms.length;
      rooms.push(room("living_room", "Living Room", bx, pubY, livingW, pubH, 1, "public"));
      door(doors, bx, r2(pubY + pubH * 0.4), 1.0, "W", lIdx);

      // Dining Room — lower 72% of pubH (offset from top, staggered height)
      if (diningW >= 1.8) {
        const diningH = r2(pubH * 0.72);
        const diningY = r2(pubY + pubH * 0.28); // 28% lower than living room top
        const dIdx    = rooms.length;
        rooms.push(room("dining_room", "Dining Room", r2(bx + livingW + WT), diningY, diningW, diningH, 1, "public"));
        door(doors, r2(bx + livingW + WT), r2(diningY + diningH * 0.45), 0.9, "W", dIdx);
      }
    }

    // SE top niche (above kitchen, within public zone) — breakfast counter or family niche
    if (kitchExt >= 1.2) {
      const nicheH = r2(pubH - kitchExt - WT * 0.5);
      if (nicheH >= 1.1) {
        rooms.push(room("niche", "Breakfast Counter", eastX, pubY, seColW, nicheH, 1, "public"));
      }
    }
  }

  // ── Row 3 (West): Service zone — utility, WC, staircase, servant ──────────
  // Note: eastX to bx+bw is occupied by Kitchen (already placed above)
  {
    let sx = bx;

    if (isDuplex) {
      // Staircase — placed first (central position in west strip)
      rooms.push(room("staircase", "Staircase", stairX, svcY, stairW, svcH, 1, "stair"));

      // Utility — left of staircase
      const utilW = r2(stairX - bx - WT);
      if (utilW >= 1.4) {
        const bathSplit = r2(utilW * 0.52);
        const bathW     = r2(utilW - bathSplit - WT);
        const uIdx = rooms.length;
        rooms.push(room("utility", "Utility Room", bx, svcY, bathSplit, svcH, 1, "service"));
        door(doors, r2(bx + bathSplit * 0.5), svcY, 0.8, "N", uIdx);
        if (bathW >= 1.0) {
          const bIdx = rooms.length;
          rooms.push(room("bathroom", "Toilet / Bath", r2(bx + bathSplit + WT), svcY, bathW, svcH, 1, "service"));
          door(doors, r2(bx + bathSplit + WT), r2(svcY + svcH * 0.45), 0.75, "W", bIdx);
        }
      }

      // Servant room / storage — right of staircase to eastX
      const srvStart = r2(stairX + stairW + WT);
      const srvW     = r2(eastX - srvStart - WT);
      if (srvW >= 1.3) {
        const svIdx = rooms.length;
        rooms.push(room("servant_room", "Servant Room", srvStart, svcY, srvW, svcH, 1, "service"));
        door(doors, r2(srvStart + srvW * 0.5), r2(svcY + svcH), 0.8, "S", svIdx);
      }
    } else {
      // Single floor: no staircase — utility + WC filling west service strip
      const svcW = r2(eastX - bx - WT);
      const utilW = r2(svcW * 0.55);
      const wcW   = r2(svcW - utilW - WT);

      if (utilW >= 1.4) {
        const uIdx = rooms.length;
        rooms.push(room("utility", "Utility Room", bx, svcY, utilW, svcH, 1, "service"));
        door(doors, r2(bx + utilW * 0.5), svcY, 0.8, "N", uIdx);
        sx = r2(bx + utilW + WT);
      }
      if (wcW >= 1.1) {
        const wIdx = rooms.length;
        rooms.push(room("bathroom", "Common Bath", sx, svcY, wcW, svcH, 1, "service"));
        door(doors, sx, r2(svcY + svcH * 0.45), 0.75, "W", wIdx);
        sx = r2(sx + wcW + WT);
      }
      // Fill any gap between WC and kitchen with storage
      const fillW = r2(eastX - sx - WT);
      if (fillW >= 1.2) {
        rooms.push(room("storage", "Storage", sx, svcY, fillW, svcH, 1, "service"));
      }
    }
  }

  // ── Row 4: Corridor / Hallway (full width) ────────────────────────────────
  {
    rooms.push(room("corridor", "Hallway / Corridor", bx, hallY, bw, hallH, 1, "corridor"));
    circulationNodes.push({
      x: r2(bx + bw * 0.5), y: r2(hallY + hallH * 0.5), floor: 1, type: "hallway",
    });
  }

  // ── Row 5: Private zone — master bedroom + additional bedrooms ────────────
  {
    let px = bx;

    if (!isDuplex) {
      // Single floor: all bedrooms here
      // Master Bedroom (SW vastu corner — largest room)
      const masterW = r2(clamp(bw * MASTER_WF, 3.0, 5.5));
      const mIdx = rooms.length;
      rooms.push(room("master_bedroom", "Master Bedroom", px, privY, masterW, privH, 1, "private"));
      door(doors, r2(px + masterW * 0.5), privY, 0.9, "N", mIdx);
      px = r2(px + masterW + WT);

      // Master Bath — side-by-side with master bedroom
      const mbW = r2(clamp(masterW * 0.38, 1.2, 2.2));
      if (mbW >= 1.2 && r2(bx + bw - px) >= mbW + 1.0) {
        const mbIdx = rooms.length;
        rooms.push(room("bathroom", "Master Bath", px, privY, mbW, privH, 1, "service"));
        door(doors, px, r2(privY + privH * 0.45), 0.75, "W", mbIdx);
        px = r2(px + mbW + WT);
      }

      // Additional bedrooms: [Bed N + Bath N] pairs
      for (let i = 2; i <= numBeds; i++) {
        const bedW  = r2(clamp(bw * BED_WF, 2.2, 4.2));
        const bathW = r2(clamp(bedW * 0.40, 0.9, 1.8));
        const unitW = r2(bedW + WT + bathW);
        const rem   = r2(bx + bw - px);
        if (rem < unitW + 0.8) break;

        const bIdx = rooms.length;
        rooms.push(room("bedroom", `Bedroom ${i}`, px, privY, bedW, privH, 1, "private"));
        door(doors, r2(px + bedW * 0.5), privY, 0.9, "N", bIdx);
        const baIdx = rooms.length;
        rooms.push(room("bathroom", `Bath ${i}`, r2(px + bedW + WT), privY, bathW, privH, 1, "service"));
        door(doors, r2(px + bedW + WT), r2(privY + privH * 0.45), 0.75, "W", baIdx);
        px = r2(px + unitW + WT);
      }

      // Walk-in Closet / dressing area — fill remaining width
      const closetW = r2(bx + bw - px);
      if (closetW >= 1.2) {
        rooms.push(room("walk_in_closet", "Walk-in Closet", px, privY, closetW, privH, 1, "private"));
      }
    } else {
      // Duplex ground floor: bedrooms for 4BHK+ only; otherwise open terrace / garden
      const bedsInGF = Math.max(0, numBeds - 3); // 3BHK→0, 4BHK→1, 5BHK→2

      if (bedsInGF === 0) {
        // Standard duplex GF: open terrace / puja area / garden
        rooms.push(room("porch", "Open Terrace / Garden", bx, privY, bw, privH, 1, "porch"));
      } else {
        // Extra bedrooms on GF
        for (let i = 1; i <= bedsInGF; i++) {
          const bedW  = r2(clamp(bw * BED_WF, 2.2, 4.2));
          const bathW = r2(clamp(bedW * 0.40, 0.9, 1.8));
          const unitW = r2(bedW + WT + bathW);
          const rem   = r2(bx + bw - px);
          if (rem < unitW + 0.8) break;

          const bIdx = rooms.length;
          rooms.push(room("bedroom", `Bedroom ${i}`, px, privY, bedW, privH, 1, "private"));
          door(doors, r2(px + bedW * 0.5), privY, 0.9, "N", bIdx);
          const baIdx = rooms.length;
          rooms.push(room("bathroom", `Bath ${i}`, r2(px + bedW + WT), privY, bathW, privH, 1, "service"));
          door(doors, r2(px + bedW + WT), r2(privY + privH * 0.45), 0.75, "W", baIdx);
          px = r2(px + unitW + WT);
        }
        // Rear terrace fills remaining
        const terrW = r2(bx + bw - px);
        if (terrW >= 1.5) {
          rooms.push(room("porch", "Rear Terrace", px, privY, terrW, privH, 1, "porch"));
        }
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // UPPER FLOORS (duplex / villa)
  // ═══════════════════════════════════════════════════════════════════════════

  for (let f = 2; f <= floors; f++) {

    // ── Front: Balcony + Open Terrace ────────────────────────────────────────
    {
      const balW  = r2(clamp(bw * 0.58, 3.0, bw * 0.75));
      const terrW = r2(bw - balW - WT);
      rooms.push(room("balcony", `Front Balcony (F${f})`, bx, foreY, balW, foreH, f, "porch"));
      if (terrW >= 1.5) {
        rooms.push(room("open_terrace", `Open Terrace (F${f})`, r2(bx + balW + WT), foreY, terrW, foreH, f, "porch"));
      }
    }

    // ── Public zone: Family Lounge (W) + Master Bedroom (E, spans SE col too) ─
    {
      // Master bedroom occupies the full east side + SE column = wider room
      const masterW = r2(clamp(bw * MASTER_WF + seColW * 0.7, 3.5, 6.5));
      const loungeW = r2(bw - masterW - WT);

      const lIdx = rooms.length;
      rooms.push(room("family_room", `Family Lounge (F${f})`, bx, pubY, loungeW, pubH, f, "public"));
      door(doors, bx, r2(pubY + pubH * 0.4), 1.0, "W", lIdx);

      if (masterW >= 2.8) {
        const mIdx = rooms.length;
        rooms.push(room("master_bedroom", `Master Bedroom (F${f})`, r2(bx + loungeW + WT), pubY, masterW, pubH, f, "private"));
        door(doors, r2(bx + loungeW + WT + masterW * 0.5), r2(pubY + pubH), 0.9, "S", mIdx);
      }
    }

    // ── Service zone: Attached Bath + Staircase + Dressing + WC/Powder ───────
    {
      // Staircase — central
      rooms.push(room("staircase", `Staircase (F${f})`, stairX, svcY, stairW, svcH, f, "stair"));
      circulationNodes.push({
        x: r2(stairX + stairW * 0.5), y: r2(svcY + svcH * 0.5), floor: f, type: "stairhead",
      });

      // Attached Bath — left of staircase
      const leftW  = r2(stairX - bx - WT);
      const bathW  = r2(clamp(leftW * 0.55, 1.2, 3.0));
      const dresW  = r2(leftW - bathW - WT);
      if (bathW >= 1.2) {
        const bIdx = rooms.length;
        rooms.push(room("bathroom", `Attached Bath (F${f})`, bx, svcY, bathW, svcH, f, "service"));
        door(doors, r2(bx + bathW * 0.5), svcY, 0.75, "N", bIdx);
      }
      if (dresW >= 1.3) {
        const dIdx = rooms.length;
        rooms.push(room("study", `Dressing Room (F${f})`, r2(bx + bathW + WT), svcY, dresW, svcH, f, "service"));
        door(doors, r2(bx + bathW + WT), r2(svcY + svcH * 0.4), 0.75, "W", dIdx);
      }

      // Right of staircase: Study / WC fill (east portion)
      const rStart = r2(stairX + stairW + WT);
      const rWidth = r2(bx + bw - rStart);
      if (rWidth >= 2.0) {
        const wcW   = r2(clamp(rWidth * 0.45, 1.2, 2.5));
        const studW = r2(rWidth - wcW - WT);
        if (wcW >= 1.2) {
          const wIdx = rooms.length;
          rooms.push(room("bathroom", `WC / Powder Room (F${f})`, r2(bx + bw - wcW), svcY, wcW, svcH, f, "service"));
          door(doors, r2(bx + bw - wcW + wcW * 0.5), svcY, 0.75, "N", wIdx);
        }
        if (studW >= 1.4) {
          const sIdx = rooms.length;
          rooms.push(room("study", `Study Room (F${f})`, rStart, svcY, studW, svcH, f, "service"));
          door(doors, r2(rStart + studW * 0.5), r2(svcY + svcH), 0.8, "S", sIdx);
        }
      } else if (rWidth >= 1.3) {
        rooms.push(room("bathroom", `WC / Powder Room (F${f})`, rStart, svcY, rWidth, svcH, f, "service"));
      }
    }

    // ── Landing (full width) ──────────────────────────────────────────────────
    {
      rooms.push(room("corridor", `Landing (F${f})`, bx, hallY, bw, hallH, f, "corridor"));
      circulationNodes.push({
        x: r2(bx + bw * 0.5), y: r2(hallY + hallH * 0.5), floor: f, type: "landing",
      });
    }

    // ── Upper private zone: remaining bedrooms + baths + rear terrace ─────────
    {
      // numBeds - 1 (guest in GF public) - bedsInGF - 1 (master in UF public)
      const bedsInGF     = Math.max(0, numBeds - 3);
      const bedsUF       = Math.max(0, numBeds - bedsInGF - 1); // exclude master (in public)
      const firstBedNum  = bedsInGF + 2;
      let px = bx;

      for (let i = 0; i < bedsUF; i++) {
        const bedW  = r2(clamp(bw * BED_WF, 2.2, 4.2));
        const bathW = r2(clamp(bedW * 0.40, 0.9, 1.8));
        const unitW = r2(bedW + WT + bathW);
        const rem   = r2(bx + bw - px);
        if (rem < unitW + 0.8) break;

        const n    = firstBedNum + i;
        const bIdx = rooms.length;
        rooms.push(room("bedroom", `Bedroom ${n} (F${f})`, px, privY, bedW, privH, f, "private"));
        door(doors, r2(px + bedW * 0.5), privY, 0.9, "N", bIdx);
        const baIdx = rooms.length;
        rooms.push(room("bathroom", `Bath ${n} (F${f})`, r2(px + bedW + WT), privY, bathW, privH, f, "service"));
        door(doors, r2(px + bedW + WT), r2(privY + privH * 0.45), 0.75, "W", baIdx);
        px = r2(px + unitW + WT);
      }

      // Rear Balcony / Open Terrace — fills remaining width
      const terrW = r2(bx + bw - px);
      if (terrW >= 1.5) {
        rooms.push(room("balcony", `Rear Terrace (F${f})`, px, privY, terrW, privH, f, "porch"));
      }
    }
  }

  // ── Walls (all floors), windows, adjacency ────────────────────────────────
  for (let f = 1; f <= floors; f++) {
    walls.push(...generateWalls(rooms, bx, by, bw, bd, f));
  }

  const windows        = generateWindows(rooms, { x: bx, y: by, width: bw, height: bd });
  const adjacencyGraph = buildAdjacencyGraph(rooms);
  const hallways       = rooms.filter((r) => r.zone === "corridor");

  return {
    rooms, walls, hallways, stairs, doors, windows,
    buildableZone: { x: bx, y: by, width: bw, height: bd },
    adjacencyGraph, circulationNodes,
  };
}
