/**
 * Architectural Layout Engine v9 — Circulation-First Generator
 *
 * Pipeline (architecture-first, not rectangle-packing):
 *  1. Legal buildable envelope   — setbacks → bx, by, bw, bd (all rooms INSIDE this)
 *  2. Stair spine placed first   — central organising element for multi-floor
 *  3. Five proportional zones    — FORECOURT | PUBLIC | SERVICE | CORRIDOR | PRIVATE
 *  4. Column structure           — east kitchen column (vastu SE) + centred stair column
 *  5. Ground floor               — forecourt → public zone → service+stair → corridor → private
 *  6. Upper floors               — balcony + master suite (F1) → landing → bedrooms → terrace
 *  7. Walls / windows / adjacency graph
 *
 * Architectural principles:
 *  • ZERO rooms placed outside the legal buildable envelope
 *  • Vastu compliance: kitchen SE, master SW, pooja NE, entrance N/NE
 *  • Privacy gradient: street → foyer → public → service → corridor → private (rear)
 *  • Staircase centred in building width (organising spine, not afterthought)
 *  • Room sizes hierarchical: master > standard bed > service > utility
 *  • No dead space: remainder is terrace, walk-in closet, or store
 *  • Upper floors lean private/terrace — not a copy of GF bands
 */

const WT = 0.23; // 230 mm standard masonry wall thickness

// ─── Column fractions (of buildable width bw) ─────────────────────────────
const E_COL_WF   = 0.26;  // east kitchen/dining column fraction
const STAIR_WF   = 0.13;  // staircase core width fraction (centred in bw)
const PARKING_WF = 0.36;  // car parking fraction
const FOYER_WF   = 0.22;  // entrance foyer fraction
const MASTER_WF  = 0.44;  // master bedroom fraction of bw
const BED_WF     = 0.27;  // standard bedroom fraction of bw

// ─── Zone depth fractions (of buildable depth bd) ─────────────────────────
const FORE_F = 0.14;  // forecourt
const PUB_F  = 0.27;  // public zone
const SVC_F  = 0.18;  // service + stair zone
const HALL_F = 0.09;  // corridor / landing
// Private = remaining bd

// ─── Public types ─────────────────────────────────────────────────────────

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

// ─── Typology config ───────────────────────────────────────────────────────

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

// ─── Helpers ──────────────────────────────────────────────────────────────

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

// ─── Wall Generation ──────────────────────────────────────────────────────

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

// ─── Window Generation ─────────────────────────────────────────────────────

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

// ─── Adjacency Graph ───────────────────────────────────────────────────────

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

// ─── Main export ───────────────────────────────────────────────────────────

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
  const numBeds  = clamp(params.numBedrooms ?? (floors >= 2 ? 3 : 2), 1, 6);
  const isDuplex = floors > 1;

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 1 — LEGAL BUILDABLE ENVELOPE
  // All coordinates that follow are relative to the plot origin (0,0).
  // Nothing ever escapes bx→bx+bw / by→by+bd.
  // ══════════════════════════════════════════════════════════════════════════
  const bx = r2(setbackSide);
  const by = r2(setbackFront);
  const bw = r2(plotW - setbackSide * 2);
  const bd = r2(plotD  - setbackFront - setbackRear);

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 2 — ZONE BAND DEPTHS  (proportional, overflow-safe)
  // Five horizontal bands from front (north/entry) to rear.
  // ══════════════════════════════════════════════════════════════════════════
  const nWalls   = 4;                                  // walls between 5 bands
  const bdUsable = r2(bd - nWalls * WT);

  // Raw proportional heights
  let foreH = r2(clamp(bdUsable * FORE_F, 1.5, 2.4));
  let pubH  = r2(clamp(bdUsable * PUB_F,  3.0, 5.5));
  let svcH  = r2(clamp(bdUsable * SVC_F,  1.8, 3.5));
  let hallH = r2(Math.max(1.0, bdUsable * HALL_F));
  let privH = r2(bdUsable - foreH - pubH - svcH - hallH);

  // Ensure private zone has at least 2.6 m (smallest viable bedroom depth)
  if (privH < 2.6) {
    const deficit = r2(2.6 - privH);
    // Trim service zone first (stair is there and can be shallower)
    const trimSvc = Math.min(deficit, svcH - 1.6);
    if (trimSvc > 0) { svcH = r2(svcH - trimSvc); privH = r2(privH + trimSvc); }
    // If still short, trim public zone
    if (privH < 2.6) {
      const trimPub = Math.min(2.6 - privH, pubH - 2.4);
      if (trimPub > 0) { pubH = r2(pubH - trimPub); privH = r2(privH + trimPub); }
    }
  }

  // Band Y-coordinates (each band starts immediately after previous + one wall)
  const foreY = by;
  const pubY  = r2(foreY + foreH + WT);
  const svcY  = r2(pubY  + pubH  + WT);
  const hallY = r2(svcY  + svcH  + WT);
  const privY = r2(hallY + hallH + WT);

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 3 — COLUMN STRUCTURE
  // East column: kitchen (SE, vastu) + dining/breakfast above it.
  // Stair column: centred in full building width — organising spine.
  // ══════════════════════════════════════════════════════════════════════════
  const eColW  = r2(clamp(bw * E_COL_WF, 2.5, 4.5));
  const eastX  = r2(bx + bw - eColW);                   // left edge of east column
  const stairW = r2(clamp(bw * STAIR_WF, 1.35, 2.1));
  const stairX = r2(bx + (bw - stairW) / 2);            // centred in full buildable width

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 4 — STAIR SPINE  (placed before any rooms)
  // ══════════════════════════════════════════════════════════════════════════
  const rooms:            LayoutRoom[]      = [];
  const stairs:           Staircase[]       = [];
  const doors:            DoorSwing[]       = [];
  const circulationNodes: CirculationNode[] = [];

  // Shorthand to add a door to the LAST pushed room
  const addDoor = (cx: number, cy: number, w: number, wall: "N"|"S"|"E"|"W") => {
    doors.push({ cx: r2(cx), cy: r2(cy), width: w, wall, roomIdx: rooms.length - 1 });
  };

  if (isDuplex) {
    stairs.push({
      x: stairX, y: svcY, width: stairW, height: svcH,
      connectsFloors: Array.from({ length: floors }, (_, i) => i + 1),
    });
  }
  circulationNodes.push({ x: r2(bx + bw * 0.5), y: foreY, floor: 1, type: "entry" });

  // ══════════════════════════════════════════════════════════════════════════
  // GROUND FLOOR
  // ══════════════════════════════════════════════════════════════════════════

  // ── Band 1: FORECOURT (parking · foyer · puja · powder) ──────────────────
  {
    // Car Parking — east side (vastu: vehicle space east/south of entry)
    const parkW = r2(clamp(bw * PARKING_WF, 2.8, 5.2));
    const parkX = r2(bx + bw - parkW);
    rooms.push(room("parking", "Car Parking", parkX, foreY, parkW, foreH, 1, "parking"));

    // Entrance Foyer — west/centre (main entrance off front road)
    const foyerW = r2(clamp(bw * FOYER_WF, 1.8, 3.5));
    rooms.push(room("foyer", "Entrance Foyer", bx, foreY, foyerW, foreH, 1, "porch"));
    addDoor(r2(bx + foyerW * 0.5), foreY, 1.1, "N");

    // Puja Room — NE corner (vastu auspicious) — only on wider plots
    const pujaW = bw >= 10.0 ? r2(clamp(bw * 0.12, 1.5, 2.5)) : 0;
    let midStart = r2(bx + foyerW + WT);
    if (pujaW >= 1.5) {
      rooms.push(room("puja_room", "Puja Room", midStart, foreY, pujaW, foreH, 1, "public"));
      addDoor(r2(midStart + pujaW * 0.5), r2(foreY + foreH), 0.75, "S");
      midStart = r2(midStart + pujaW + WT);
    }

    // Powder Room / Guest WC — fills gap between foyer/puja and parking
    const powderW = r2(parkX - midStart - WT);
    if (powderW >= 1.0) {
      rooms.push(room("bathroom", "Powder Room", midStart, foreY, powderW, foreH, 1, "service"));
      addDoor(midStart, r2(foreY + foreH * 0.5), 0.75, "W");
    }
  }

  // ── East column: KITCHEN (SE, vastu) — bridge spanning pub+svc zones ─────
  // Kitchen deliberately taller than any single zone: it bridges from mid-public
  // through the full service zone, giving it a real Indian kitchen depth (3–4 m).
  {
    const kitchExt = r2(clamp(pubH * 0.50, 1.1, 2.0)); // distance it reaches INTO public zone
    const kitchY   = r2(pubY + pubH - kitchExt);
    const kitchH   = r2(kitchExt + WT + svcH);

    rooms.push(room("kitchen", "Kitchen", eastX, kitchY, eColW, kitchH, 1, "service"));
    addDoor(r2(eastX + eColW * 0.5), r2(kitchY + kitchH), 0.9, "S"); // door to corridor
    addDoor(eastX, r2(kitchY + kitchExt * 0.5), 0.8, "W");           // service window to dining

    // Dining Room — sits ABOVE kitchen in the east column (north end)
    const diningH = r2(pubH - kitchExt - WT * 0.5);
    if (diningH >= 1.4) {
      rooms.push(room("dining_room", diningH >= 2.2 ? "Dining Room" : "Breakfast Counter",
        eastX, pubY, eColW, diningH, 1, "public"));
      addDoor(eastX, r2(pubY + diningH * 0.5), 0.9, "W");
    }
  }

  // ── Band 2: PUBLIC ZONE — living (+ separate dining on wide plots) ────────
  {
    const pubW = r2(eastX - bx - WT); // west of east column

    if (pubW < 5.5 || numBeds <= 2) {
      // Narrow / small: open-plan living/dining
      rooms.push(room("living_room", "Living / Dining", bx, pubY, pubW, pubH, 1, "public"));
      addDoor(bx, r2(pubY + pubH * 0.45), 1.0, "W");
    } else {
      // Wider: living (dominant) + separate dining staggered below it
      const livingW = r2(pubW * 0.63);
      const diningW = r2(pubW - livingW - WT);

      rooms.push(room("living_room", "Living Room", bx, pubY, livingW, pubH, 1, "public"));
      addDoor(bx, r2(pubY + pubH * 0.4), 1.0, "W");

      if (diningW >= 2.0) {
        // Dining is staggered: starts 28% lower so living room feels dominant
        const sepDiningH = r2(pubH * 0.72);
        const sepDiningY = r2(pubY + pubH * 0.28);
        rooms.push(room("dining_room", "Dining Room",
          r2(bx + livingW + WT), sepDiningY, diningW, sepDiningH, 1, "public"));
        addDoor(r2(bx + livingW + WT), r2(sepDiningY + sepDiningH * 0.45), 0.9, "W");
      }
    }
  }

  // ── Band 3: SERVICE ZONE — utility · stair · servant ──────────────────────
  // East column is already occupied by Kitchen (bridge placed above).
  {
    if (isDuplex) {
      rooms.push(room("staircase", "Staircase", stairX, svcY, stairW, svcH, 1, "stair"));
      circulationNodes.push({ x: r2(stairX + stairW * 0.5), y: r2(svcY + svcH * 0.5), floor: 1, type: "stairhead" });

      // LEFT of stair: utility + small bath
      const leftW = r2(stairX - bx - WT);
      if (leftW >= 2.2) {
        const utilW = r2(leftW * 0.55);
        const bathW = r2(leftW - utilW - WT);
        rooms.push(room("utility", "Utility Room", bx, svcY, utilW, svcH, 1, "service"));
        addDoor(r2(bx + utilW * 0.5), svcY, 0.8, "N");
        if (bathW >= 1.0) {
          rooms.push(room("bathroom", "Common Bath", r2(bx + utilW + WT), svcY, bathW, svcH, 1, "service"));
          addDoor(r2(bx + utilW + WT), r2(svcY + svcH * 0.5), 0.75, "W");
        }
      } else if (leftW >= 1.2) {
        rooms.push(room("utility", "Utility", bx, svcY, leftW, svcH, 1, "service"));
        addDoor(r2(bx + leftW * 0.5), svcY, 0.8, "N");
      }

      // RIGHT of stair: servant room or store (between stair and east column)
      const srvX = r2(stairX + stairW + WT);
      const srvW = r2(eastX - srvX - WT);
      if (srvW >= 1.4) {
        rooms.push(room("servant_room", "Servant Room", srvX, svcY, srvW, svcH, 1, "service"));
        addDoor(r2(srvX + srvW * 0.5), r2(svcY + svcH), 0.8, "S");
      } else if (srvW >= 0.8) {
        rooms.push(room("storage", "Store Room", srvX, svcY, srvW, svcH, 1, "service"));
      }
    } else {
      // Single floor — full service zone (utility + common bath, no stair)
      const svcAvailW = r2(eastX - bx - WT);
      const utilW     = r2(svcAvailW * 0.52);
      const wcW       = r2(svcAvailW - utilW - WT);
      if (utilW >= 1.4) {
        rooms.push(room("utility", "Utility Room", bx, svcY, utilW, svcH, 1, "service"));
        addDoor(r2(bx + utilW * 0.5), svcY, 0.8, "N");
      }
      if (wcW >= 1.1) {
        rooms.push(room("bathroom", "Common Bath", r2(bx + utilW + WT), svcY, wcW, svcH, 1, "service"));
        addDoor(r2(bx + utilW + WT), r2(svcY + svcH * 0.5), 0.75, "W");
      }
    }
  }

  // ── Band 4: CORRIDOR — full-width circulation spine ───────────────────────
  rooms.push(room("corridor", "Hallway / Corridor", bx, hallY, bw, hallH, 1, "corridor"));
  circulationNodes.push({ x: r2(bx + bw * 0.5), y: r2(hallY + hallH * 0.5), floor: 1, type: "hallway" });

  // ── Band 5: PRIVATE ZONE — master · bedrooms · baths ──────────────────────
  {
    // Duplex: push most beds to upper floor; GF gets 0 (3BHK) or 1–2 (4BHK+)
    const gfBeds = isDuplex ? clamp(numBeds - 3, 0, 2) : numBeds;

    if (gfBeds === 0 && isDuplex) {
      // Standard duplex GF: rear garden / open terrace (designed void, not dead space)
      rooms.push(room("porch", "Rear Garden / Terrace", bx, privY, bw, privH, 1, "porch"));
    } else {
      let px = bx;

      // Master bedroom always first (SW corner — vastu auspicious)
      const masterW = r2(clamp(bw * MASTER_WF, 3.0, 5.5));
      const mBathW  = r2(clamp(masterW * 0.38, 1.1, 2.2));
      const mUnitW  = r2(masterW + WT + mBathW);

      if (r2(bx + bw - px) >= mUnitW) {
        rooms.push(room("master_bedroom", isDuplex ? "Guest Bedroom" : "Master Bedroom",
          px, privY, masterW, privH, 1, "private"));
        addDoor(r2(px + masterW * 0.5), privY, 0.9, "N");
        rooms.push(room("bathroom", isDuplex ? "Bath 1" : "Master Bath",
          r2(px + masterW + WT), privY, mBathW, privH, 1, "service"));
        addDoor(r2(px + masterW + WT), r2(privY + privH * 0.45), 0.75, "W");
        px = r2(px + mUnitW + WT);
      }

      // Additional bedrooms (up to gfBeds total, already placed master above)
      for (let i = 2; i <= gfBeds; i++) {
        const bedW  = r2(clamp(bw * BED_WF, 2.2, 4.2));
        const bathW = r2(clamp(bedW * 0.40, 1.0, 1.9));
        const unitW = r2(bedW + WT + bathW);
        if (r2(bx + bw - px) < unitW + 0.8) break;

        rooms.push(room("bedroom", `Bedroom ${i}`, px, privY, bedW, privH, 1, "private"));
        addDoor(r2(px + bedW * 0.5), privY, 0.9, "N");
        rooms.push(room("bathroom", `Bath ${i}`, r2(px + bedW + WT), privY, bathW, privH, 1, "service"));
        addDoor(r2(px + bedW + WT), r2(privY + privH * 0.45), 0.75, "W");
        px = r2(px + unitW + WT);
      }

      // Remainder: walk-in closet or terrace
      const remW = r2(bx + bw - px);
      if (remW >= 1.5) {
        rooms.push(room(
          remW >= 2.5 ? "walk_in_closet" : "porch",
          remW >= 2.5 ? "Walk-in Closet" : "Rear Terrace",
          px, privY, remW, privH, 1, remW >= 2.5 ? "private" : "porch",
        ));
      }
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // UPPER FLOORS — simplified, bedroom-focused, terrace-rich
  // Each upper floor uses the same Y band positions as GF (same storey height).
  // ══════════════════════════════════════════════════════════════════════════

  // How many beds are left for upper floors?
  const gfBedsPlaced = isDuplex ? clamp(numBeds - 3, 0, 2) : numBeds;
  let ufBedsRemaining = isDuplex ? numBeds - gfBedsPlaced : 0;
  // bed counter (continues from GF bed numbering)
  let nextBedNum = gfBedsPlaced + 1;

  for (let f = 2; f <= floors; f++) {
    const isTop = f === floors;

    // ── Front: balcony (60%) + open terrace (40%) ──────────────────────────
    {
      const balW  = r2(clamp(bw * 0.60, 3.0, bw * 0.78));
      const terrW = r2(bw - balW - WT);
      rooms.push(room("balcony", `Front Balcony (F${f})`, bx, foreY, balW, foreH, f, "porch"));
      if (terrW >= 1.5) {
        rooms.push(room("open_terrace", `Open Terrace (F${f})`, r2(bx + balW + WT), foreY, terrW, foreH, f, "porch"));
      }
    }

    // ── Public band: master suite on F1 only (family lounge + master bed) ──
    if (f === 2 && ufBedsRemaining > 0) {
      // Master bedroom: takes east portion (wider, better light — vastu SW)
      const masterW = r2(clamp(bw * (MASTER_WF + 0.06), 3.8, 6.5)); // slightly larger on UF
      const loungeW = r2(bw - masterW - WT);

      if (loungeW >= 2.2) {
        rooms.push(room("family_room", `Family Lounge (F${f})`, bx, pubY, loungeW, pubH, f, "public"));
        addDoor(bx, r2(pubY + pubH * 0.4), 1.0, "W");
      }
      const masterStartX = r2(bx + (loungeW >= 2.2 ? loungeW + WT : 0));
      const masterActualW = loungeW >= 2.2 ? masterW : bw;
      rooms.push(room("master_bedroom", `Master Bedroom (F${f})`, masterStartX, pubY, masterActualW, pubH, f, "private"));
      addDoor(r2(masterStartX + masterActualW * 0.5), r2(pubY + pubH), 0.9, "S");
      ufBedsRemaining--; // master counted
    } else if (f > 2 && ufBedsRemaining > 0) {
      // Higher floors: no separate master — just a large bedroom in public band
      const bedW = r2(clamp(bw * 0.55, 3.5, bw * 0.7));
      rooms.push(room("bedroom", `Bedroom ${nextBedNum} (F${f})`, bx, pubY, bedW, pubH, f, "private"));
      addDoor(r2(bx + bedW * 0.5), r2(pubY + pubH), 0.9, "S");
      nextBedNum++;
      ufBedsRemaining--;
    }

    // ── Service band: stair + attached bath + dressing / study ───────────────
    {
      rooms.push(room("staircase", `Staircase (F${f})`, stairX, svcY, stairW, svcH, f, "stair"));
      circulationNodes.push({ x: r2(stairX + stairW * 0.5), y: r2(svcY + svcH * 0.5), floor: f, type: "stairhead" });

      // Left of stair: master attached bath (F1) or standard bath (F2+)
      const leftW = r2(stairX - bx - WT);
      if (leftW >= 2.0) {
        const bathW = r2(clamp(leftW * 0.56, 1.2, 2.6));
        const dresW = r2(leftW - bathW - WT);
        rooms.push(room("bathroom", f === 2 ? `Master Bath (F${f})` : `Bathroom (F${f})`,
          bx, svcY, bathW, svcH, f, "service"));
        addDoor(r2(bx + bathW * 0.5), svcY, 0.75, "N");
        if (dresW >= 1.2) {
          rooms.push(room(f === 2 ? "walk_in_closet" : "study",
            f === 2 ? `Dressing Room (F${f})` : `Study Room (F${f})`,
            r2(bx + bathW + WT), svcY, dresW, svcH, f, "service"));
          addDoor(r2(bx + bathW + WT), r2(svcY + svcH * 0.45), 0.75, "W");
        }
      } else if (leftW >= 1.0) {
        rooms.push(room("bathroom", `Bathroom (F${f})`, bx, svcY, leftW, svcH, f, "service"));
        addDoor(r2(bx + leftW * 0.5), svcY, 0.75, "N");
      }

      // Right of stair: WC / powder room + small study
      const rX = r2(stairX + stairW + WT);
      const rW = r2(eastX - rX - WT);
      if (rW >= 2.2) {
        const wcW   = r2(clamp(rW * 0.48, 1.2, 2.5));
        const studW = r2(rW - wcW - WT);
        rooms.push(room("bathroom", `WC Powder (F${f})`, r2(rX + studW + WT), svcY, wcW, svcH, f, "service"));
        addDoor(r2(rX + studW + WT + wcW * 0.5), svcY, 0.75, "N");
        if (studW >= 1.3) {
          rooms.push(room("study", `Study (F${f})`, rX, svcY, studW, svcH, f, "service"));
          addDoor(r2(rX + studW * 0.5), r2(svcY + svcH), 0.8, "S");
        }
      } else if (rW >= 1.0) {
        rooms.push(room("bathroom", `WC (F${f})`, rX, svcY, rW, svcH, f, "service"));
        addDoor(r2(rX + rW * 0.5), svcY, 0.75, "N");
      }
    }

    // ── Landing — full-width circulation at stair head ────────────────────
    rooms.push(room("corridor", `Landing (F${f})`, bx, hallY, bw, hallH, f, "corridor"));
    circulationNodes.push({ x: r2(bx + bw * 0.5), y: r2(hallY + hallH * 0.5), floor: f, type: "landing" });

    // ── Private band: remaining bedrooms + baths + rear terrace ──────────
    {
      // Place remaining beds on this floor (max 2 per floor to keep room count sane)
      const bedsHere = Math.min(ufBedsRemaining, 2);
      let px = bx;

      for (let i = 0; i < bedsHere; i++) {
        const bedW  = r2(clamp(bw * BED_WF, 2.2, 4.2));
        const bathW = r2(clamp(bedW * 0.40, 1.0, 1.9));
        const unitW = r2(bedW + WT + bathW);
        if (r2(bx + bw - px) < unitW + 0.8) break;

        rooms.push(room("bedroom", `Bedroom ${nextBedNum} (F${f})`, px, privY, bedW, privH, f, "private"));
        addDoor(r2(px + bedW * 0.5), privY, 0.9, "N");
        rooms.push(room("bathroom", `Bath ${nextBedNum} (F${f})`, r2(px + bedW + WT), privY, bathW, privH, f, "service"));
        addDoor(r2(px + bedW + WT), r2(privY + privH * 0.45), 0.75, "W");
        px = r2(px + unitW + WT);
        nextBedNum++;
        ufBedsRemaining--;
      }

      // Rear terrace — designed element (not leftover space)
      const terrW = r2(bx + bw - px);
      if (terrW >= 1.5) {
        rooms.push(room(isTop ? "open_terrace" : "balcony",
          isTop ? `Open Terrace (F${f})` : `Rear Terrace (F${f})`,
          px, privY, terrW, privH, f, "porch"));
      }
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 7 — WALLS · WINDOWS · ADJACENCY GRAPH
  // ══════════════════════════════════════════════════════════════════════════
  const walls: WallSegment[] = [];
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
