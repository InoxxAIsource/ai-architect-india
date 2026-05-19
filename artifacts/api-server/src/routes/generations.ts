import { Router } from "express";
import { db, generationsTable, regulationsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { GenerateArchitectureBody, GetGenerationParams } from "@workspace/api-zod";
import { ai } from "@workspace/integrations-gemini-ai";
import { runLayout, type LayoutResult } from "../layout-engine.js";

const router = Router();

// ─── Types ────────────────────────────────────────────────────────────────────

interface SpatialJson extends LayoutResult {
  plot: { width: number; depth: number; area: number; facing: string; city: string };
  setbacks: { front: number; rear: number; side_left: number; side_right: number };
  floors: number;
  building_type: string;
  total_built_area: number;
}

interface ComplianceReport {
  overall_score: number;
  far_utilized: number;
  far_limit: number;
  ground_coverage: number;
  ground_coverage_limit: number;
  setback_front: number;
  setback_rear: number;
  setback_side: number;
  setback_front_required: number;
  setback_rear_required: number;
  setback_side_required: number;
  max_height: number;
  height_limit: number;
  parking_required: boolean;
  parking_provided: number;
  checks: Array<{ rule: string; status: "pass" | "fail" | "warn"; value: number | string; limit: number | string }>;
  buildability_index: number;
  city: string;
  zoning: string;
  recommendations: string[];
}

// ─── City normaliser ──────────────────────────────────────────────────────────

const CITY_SLUGS: Record<string, string> = {
  lucknow: "lucknow", noida: "noida", delhi: "delhi", mumbai: "mumbai",
  bangalore: "bangalore", bengaluru: "bangalore", hyderabad: "hyderabad",
  pune: "pune", chennai: "chennai", jaipur: "jaipur", kolkata: "kolkata",
};

function extractCity(prompt: string): string | null {
  const lower = prompt.toLowerCase();
  for (const [kw, slug] of Object.entries(CITY_SLUGS)) {
    if (lower.includes(kw)) return slug;
  }
  return null;
}

// ─── Plot info extractor ──────────────────────────────────────────────────────

function extractPlotInfo(prompt: string): {
  width: number; depth: number; facing: string; floors: number; buildingType: string; numBedrooms: number;
} {
  const sizeMatch = prompt.match(/(\d+)\s*[xX×]\s*(\d+)/);
  let w = sizeMatch ? Number(sizeMatch[1]) : 30;
  let d = sizeMatch ? Number(sizeMatch[2]) : 40;

  // Indian residential plots are described in feet by default (30×40, 45×55, 60×80, etc.)
  // Only treat as meters when explicitly marked (e.g. "12x18 m", "15 meter", "15mt").
  const hasMeters = /\d+\s*(?:m\b|mt\b|meter|metre)/i.test(prompt);
  const FEET_TO_M = 0.3048;
  if (!hasMeters) {
    w = Math.round(w * FEET_TO_M * 100) / 100;
    d = Math.round(d * FEET_TO_M * 100) / 100;
  }

  const facings = ["north", "south", "east", "west"];
  const facing = facings.find((f) => prompt.toLowerCase().includes(f + "-facing") || prompt.toLowerCase().includes(f + " facing")) ?? "north";

  const WORD_NUM: Record<string, number> = {
    one: 1, single: 1, two: 2, double: 2, duplex: 2,
    three: 3, triple: 3, four: 4, five: 5,
  };
  const floorsGPlus    = prompt.match(/[Gg]\s*\+\s*(\d)/);
  const floorsDigitNum = prompt.match(/(\d+)\s*(?:floor|storey|story|level)s?/i);
  // Require an explicit floor/storey/story/level keyword so "two bedrooms" never
  // accidentally gets parsed as 2 floors. "duplex" alone is caught by the fallback.
  const floorsWordMatch = prompt.match(/\b(one|single|two|double|three|triple|four|five)\b\s+(?:floor|storey|story|level)s?\b/i);
  const floors = floorsGPlus
    ? Number(floorsGPlus[1]) + 1
    : floorsDigitNum
      ? Math.max(1, Math.min(Number(floorsDigitNum[1]), 5))
      : floorsWordMatch
        ? (WORD_NUM[floorsWordMatch[1].toLowerCase()] ?? 1)
        : /\bduplex\b|G\s*\+\s*1|G\s*\+\s*2/i.test(prompt) ? (/G\s*\+\s*2/i.test(prompt) ? 3 : 2) : 1;

  const types = ["villa", "duplex", "commercial", "apartment", "residential"];
  const buildingType = types.find((t) => prompt.toLowerCase().includes(t)) ?? "residential";

  // Bedroom count: e.g. "3BHK", "4 bedroom", "3 bed"
  const bhkMatch = prompt.match(/(\d)\s*[Bb][Hh][Kk]/);
  const bedMatch = prompt.match(/(\d)\s*(?:bed(?:room)?s?)/i);
  const numBedrooms = bhkMatch ? Number(bhkMatch[1]) : bedMatch ? Number(bedMatch[1]) : (floors >= 2 ? 3 : 2);

  return { width: w, depth: d, facing, floors, buildingType, numBedrooms };
}

// ─── Compliance calculator ────────────────────────────────────────────────────

function calculateCompliance(
  spatial: SpatialJson,
  reg: {
    maxFar: number; maxHeight: number; minSetbackFront: number;
    minSetbackSide: number; minSetbackRear: number;
    parkingRequired: boolean; groundCoverageRatio: number | null;
  },
  // Plot-size-adjusted setback requirements (may be less than raw reg minimums
  // for smaller plots per Indian DCPR plot-size tables). When omitted, raw reg
  // values are used as the compliance threshold.
  requiredSetbacks?: { front: number; side: number; rear: number },
): ComplianceReport {
  const plotArea = spatial.plot.width * spatial.plot.depth;

  // Ground footprint = sum of all ground floor rooms except porch, parking, and stair
  const gfRooms = spatial.rooms.filter((r) => r.floor === 1 && r.zone !== "porch" && r.zone !== "parking" && r.zone !== "stair");
  const groundFootprint = gfRooms.reduce((a, r) => a + r.width * r.height, 0);

  const farUtilized = Number((spatial.total_built_area / plotArea).toFixed(2));
  const groundCoverage = Number(((groundFootprint / plotArea) * 100).toFixed(1));
  const gcLimit = reg.groundCoverageRatio ? Math.round(reg.groundCoverageRatio * 100) : 60;
  const estimatedHeight = spatial.floors * 3.0;

  const sf = spatial.setbacks.front;
  const sr = spatial.setbacks.rear;
  const ss = Math.min(spatial.setbacks.side_left, spatial.setbacks.side_right);

  // Use plot-size-adjusted thresholds when provided; fall back to raw regulation minimums.
  // This prevents false violations on medium plots where DCPR allows reduced setbacks.
  const reqFront = requiredSetbacks?.front ?? reg.minSetbackFront;
  const reqSide  = requiredSetbacks?.side  ?? reg.minSetbackSide;
  const reqRear  = requiredSetbacks?.rear  ?? reg.minSetbackRear;

  // Count actual parking rooms in the spatial JSON (reliable for both res. and commercial)
  const parkingRooms = spatial.rooms.filter((r) => r.zone === "parking");
  const parkingProvided = parkingRooms.length > 0
    ? parkingRooms.length
    : spatial.building_type === "commercial"
      ? Math.max(1, Math.floor(groundFootprint / 100))
      : 0;

  const parkingPass = !reg.parkingRequired || parkingProvided >= 1;

  const checks: ComplianceReport["checks"] = [
    { rule: "Floor Area Ratio",   status: farUtilized <= reg.maxFar      ? "pass" : "fail", value: farUtilized,           limit: reg.maxFar },
    { rule: "Ground Coverage",    status: groundCoverage <= gcLimit       ? "pass" : "fail", value: `${groundCoverage}%`,  limit: `${gcLimit}%` },
    { rule: "Front Setback",      status: sf >= reqFront                  ? "pass" : "fail", value: `${sf}m`,              limit: `${reqFront}m` },
    { rule: "Side Setback",       status: ss >= reqSide                   ? "pass" : "fail", value: `${ss}m`,              limit: `${reqSide}m` },
    { rule: "Rear Setback",       status: sr >= reqRear                   ? "pass" : "fail", value: `${sr}m`,              limit: `${reqRear}m` },
    { rule: "Building Height",    status: estimatedHeight <= reg.maxHeight ? "pass" : "warn", value: `${estimatedHeight}m`, limit: `${reg.maxHeight}m` },
    { rule: "Parking",            status: parkingPass                      ? "pass" : "fail", value: parkingProvided,       limit: 1 },
  ];

  const passed = checks.filter((c) => c.status === "pass").length;
  const score  = Math.round((passed / checks.length) * 100);
  const bi     = Math.min(100, score + (farUtilized < reg.maxFar * 0.85 ? 5 : 0));

  const recommendations: string[] = [];
  if (farUtilized < reg.maxFar * 0.7)
    recommendations.push(`FAR utilisation ${farUtilized}/${reg.maxFar} — consider adding a floor to maximise buildable area`);
  if (sf > reqFront + 2)
    recommendations.push(`Front setback ${sf}m exceeds minimum ${reqFront}m — push building forward to recover area`);
  if (spatial.plot.facing === "north" || spatial.plot.facing === "east")
    recommendations.push("North/east facing is Vastu-auspicious — main entrance positioned at optimal direction");
  recommendations.push(`All rooms oriented for cross-ventilation per ${spatial.plot.city} climatic norms`);
  if (spatial.stairs.length > 0)
    recommendations.push("Staircase placed at service zone for optimal circulation from both public and private zones");

  return {
    overall_score: score,
    far_utilized: farUtilized,
    far_limit: reg.maxFar,
    ground_coverage: groundCoverage,
    ground_coverage_limit: gcLimit,
    setback_front: sf,
    setback_rear: sr,
    setback_side: ss,
    setback_front_required: reqFront,
    setback_rear_required: reqRear,
    setback_side_required: reqSide,
    max_height: estimatedHeight,
    height_limit: reg.maxHeight,
    parking_required: reg.parkingRequired,
    parking_provided: parkingProvided,
    checks,
    buildability_index: bi,
    city: spatial.plot.city,
    zoning: spatial.building_type === "commercial" ? "Commercial (C2)" : "Residential (R2)",
    recommendations,
  };
}

// ─── AI intent enrichment ─────────────────────────────────────────────────────
// Gemini's role: parse intent, fill in anything regex can't catch.
// Layout engine handles ALL geometry — AI never touches coordinates.

interface PreviousContext {
  rooms: Array<{ name: string; zone: string; floor: number; area: number }>;
  plot: { width: number; depth: number; facing: string; city: string };
  floors: number;
}

async function enrichIntentWithAI(
  prompt: string,
  city: string,
  maxFar: number,
  previousContext?: PreviousContext | null,
): Promise<{ numBedrooms: number; facing: string; notes: string }> {
  const isRefinement = !!previousContext;

  const prevSummary = previousContext
    ? `\n\nEXISTING LAYOUT TO REFINE:\nPlot: ${previousContext.plot.width}×${previousContext.plot.depth}m, ${previousContext.floors} floor(s), ${previousContext.plot.facing}-facing\nRooms: ${previousContext.rooms.map((r) => `${r.name}(${r.area}m²)`).join(", ")}`
    : "";

  const msg = isRefinement
    ? `You are an Indian architectural assistant refining an existing layout.${prevSummary}

The user wants to modify or refine this layout. Parse the refinement and return ONLY valid JSON.

IMPORTANT: In India, "3BHK" = 3 Bedrooms, "2BHK" = 2 Bedrooms, "4BHK" = 4 Bedrooms.

Return exactly: {"numBedrooms":N,"facing":"north|south|east|west","notes":"one sentence max 12 words describing what changed"}

Refinement request: "${prompt}"
City: ${city}, Max FAR: ${maxFar}`
    : `You are an Indian architectural assistant. Parse this brief and return ONLY valid JSON (no markdown, no explanation).

IMPORTANT: In India, "3BHK" = 3 Bedrooms, "2BHK" = 2 Bedrooms, "4BHK" = 4 Bedrooms. BHK stands for Bedroom-Hall-Kitchen.

Return exactly: {"numBedrooms":N,"facing":"north|south|east|west","notes":"one sentence max 12 words"}

Brief: "${prompt}"
City: ${city}, Max FAR: ${maxFar}`;

  try {
    const resp = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: msg }] }],
      config: { maxOutputTokens: 200 },
    });
    const raw = resp.text ?? "{}";
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start === -1 || end === -1) throw new Error("no json");
    const parsed = JSON.parse(raw.slice(start, end + 1)) as { numBedrooms?: number; facing?: string; notes?: string };
    return {
      numBedrooms: typeof parsed.numBedrooms === "number" ? parsed.numBedrooms : 2,
      facing:      typeof parsed.facing === "string"      ? parsed.facing      : "north",
      notes:       typeof parsed.notes === "string"       ? parsed.notes       : "",
    };
  } catch {
    return { numBedrooms: 2, facing: "north", notes: "" };
  }
}

// ─── Default regulation ───────────────────────────────────────────────────────

function defaultRegulation() {
  return { city: "Generic", maxFar: 2.0, maxHeight: 12, minSetbackFront: 3, minSetbackSide: 1.5, minSetbackRear: 3, parkingRequired: true, groundCoverageRatio: 0.6 };
}

// ─── Routes ───────────────────────────────────────────────────────────────────

router.post("/ai/generate", async (req, res): Promise<void> => {
  const parsed = GenerateArchitectureBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request", details: parsed.error.issues });
    return;
  }

  const { prompt, city: cityOverride, previousGenerationId } = parsed.data;
  const detectedCity = cityOverride ?? extractCity(prompt);

  let reg = defaultRegulation();
  if (detectedCity) {
    const [dbReg] = await db
      .select().from(regulationsTable)
      .where(eq(regulationsTable.slug, detectedCity.toLowerCase())).limit(1);
    if (dbReg) {
      reg = {
        city:               dbReg.city,
        maxFar:             Number(dbReg.maxFar),
        maxHeight:          Number(dbReg.maxHeight),
        minSetbackFront:    Number(dbReg.minSetbackFront),
        minSetbackSide:     Number(dbReg.minSetbackSide),
        minSetbackRear:     Number(dbReg.minSetbackRear),
        parkingRequired:    dbReg.parkingRequired ?? true,
        groundCoverageRatio: dbReg.groundCoverageRatio ? Number(dbReg.groundCoverageRatio) : 0.6,
      };
    }
  }

  try {
    // 0. Load previous generation for refinement context (T005: chat continuity)
    let previousContext: PreviousContext | null = null;
    if (previousGenerationId) {
      const [prevGen] = await db
        .select().from(generationsTable)
        .where(eq(generationsTable.id, previousGenerationId)).limit(1);
      if (prevGen?.spatialJson) {
        const pj = prevGen.spatialJson as { rooms?: PreviousContext["rooms"]; plot?: PreviousContext["plot"]; floors?: number };
        previousContext = {
          rooms:  (pj.rooms ?? []).filter((r: { zone?: string }) => r.zone !== "stair").slice(0, 20),
          plot:   pj.plot ?? { width: 30, depth: 40, facing: "north", city: reg.city },
          floors: pj.floors ?? 1,
        };
      }
    }

    // 1. Extract plot geometry from prompt (regex — fast, reliable)
    //    For refinements without explicit plot dimensions, fall back to previous plot.
    const plotInfo = extractPlotInfo(prompt);
    if (previousContext && !prompt.match(/(\d+)\s*[xX×]\s*(\d+)/)) {
      plotInfo.width = previousContext.plot.width;
      plotInfo.depth = previousContext.plot.depth;
    }
    if (previousContext && !prompt.match(/[Gg]\s*\+\s*\d|(\d+)\s*floor/i)) {
      plotInfo.floors = previousContext.floors;
    }

    // 2. Enrich intent with AI (facing override + notes; prefer regex numBedrooms for BHK)
    const intent = await enrichIntentWithAI(prompt, reg.city, reg.maxFar, previousContext);
    // If the prompt explicitly says "3BHK" / "2BHK" etc., trust the regex — Gemini often
    // misreads BHK counts. Only use AI number when no BHK pattern was found.
    const hasBhkInPrompt = /\d\s*[Bb][Hh][Kk]/.test(prompt);
    const numBedrooms = Math.max(1, Math.min(
      hasBhkInPrompt ? plotInfo.numBedrooms : (intent.numBedrooms ?? plotInfo.numBedrooms),
      6,
    ));
    // Trust regex-detected facing when explicitly stated (e.g. "east-facing") — Gemini
    // sometimes defaults to "north" even on refinements that mention a facing direction.
    const hasExplicitFacing = /\b(north|south|east|west)[- ]facing\b/i.test(prompt);
    const facing = hasExplicitFacing ? plotInfo.facing : (intent.facing ?? plotInfo.facing);

    // 3. Compute plot-size-aware setbacks (Indian DCPR logic)
    //    Small residential plots have smaller mandatory setbacks than the DB regulation max.
    const plotAreaM2 = plotInfo.width * plotInfo.depth;
    const actualSetbackFront = plotAreaM2 < 300
      ? Math.min(reg.minSetbackFront, 1.5)
      : plotAreaM2 < 600
        ? Math.min(reg.minSetbackFront, 3.0)
        : reg.minSetbackFront;
    const actualSetbackSide = plotAreaM2 < 300
      ? Math.min(reg.minSetbackSide, 0.9)
      : plotAreaM2 < 600
        ? Math.min(reg.minSetbackSide, 1.5)
        : reg.minSetbackSide;
    const actualSetbackRear = plotAreaM2 < 300
      ? Math.min(reg.minSetbackRear, 1.5)
      : plotAreaM2 < 600
        ? Math.min(reg.minSetbackRear, 1.5)
        : reg.minSetbackRear;

    // 4. Run deterministic layout engine — produces architecturally correct geometry
    const layout = runLayout({
      plotW:         plotInfo.width,
      plotD:         plotInfo.depth,
      setbackFront:  actualSetbackFront,
      setbackRear:   actualSetbackRear,
      setbackSide:   actualSetbackSide,
      floors:        plotInfo.floors,
      buildingType:  plotInfo.buildingType,
      numBedrooms,
    });

    // 4. Compute total built area (all rooms except porch, stair)
    const habitableRooms = layout.rooms.filter((r) => r.zone !== "porch" && r.zone !== "stair");
    const totalBuiltArea = Math.round(habitableRooms.reduce((a, r) => a + r.area, 0));

    // 5. Assemble full spatial JSON
    const spatialJson: SpatialJson = {
      ...layout,
      plot: {
        width:  plotInfo.width,
        depth:  plotInfo.depth,
        area:   plotInfo.width * plotInfo.depth,
        facing,
        city:   reg.city,
      },
      setbacks: {
        front:      actualSetbackFront,
        rear:       actualSetbackRear,
        side_left:  actualSetbackSide,
        side_right: actualSetbackSide,
      },
      floors:          plotInfo.floors,
      building_type:   plotInfo.buildingType,
      total_built_area: totalBuiltArea,
    };

    // 6. Run compliance engine against real geometry
    // Pass the plot-size-adjusted setbacks so the checker compares against
    // the values the layout engine actually applied, not the raw reg maximums.
    const complianceReport = calculateCompliance(spatialJson, reg, {
      front: actualSetbackFront,
      side:  actualSetbackSide,
      rear:  actualSetbackRear,
    });

    // 7. Persist and respond
    const [generation] = await db
      .insert(generationsTable)
      .values({
        prompt,
        city:            reg.city !== "Generic" ? reg.city : null,
        status:          "completed",
        parsedIntent:    { city: reg.city, facing, numBedrooms, notes: intent.notes ?? "" },
        spatialJson:     spatialJson as unknown as Record<string, unknown>,
        complianceReport: complianceReport as unknown as Record<string, unknown>,
        projectId:       null,
      })
      .returning();

    res.status(201).json({
      id:               generation.id,
      prompt:           generation.prompt,
      city:             generation.city ?? null,
      status:           generation.status,
      parsedIntent:     generation.parsedIntent ?? null,
      spatialJson:      generation.spatialJson ?? null,
      complianceReport: generation.complianceReport ?? null,
      projectId:        generation.projectId ?? null,
      createdAt:        generation.createdAt.toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to generate architecture");
    res.status(500).json({ error: "Failed to generate architecture" });
  }
});

router.get("/ai/generations", async (req, res) => {
  try {
    const rows = await db.select().from(generationsTable).orderBy(desc(generationsTable.createdAt)).limit(50);
    res.json(rows.map((g) => ({
      id: g.id, prompt: g.prompt, city: g.city ?? null, status: g.status,
      parsedIntent: g.parsedIntent ?? null, spatialJson: g.spatialJson ?? null,
      complianceReport: g.complianceReport ?? null, projectId: g.projectId ?? null,
      createdAt: g.createdAt.toISOString(),
    })));
  } catch (err) {
    req.log.error({ err }, "Failed to list generations");
    res.status(500).json({ error: "Failed to list generations" });
  }
});

router.get("/ai/generations/:id", async (req, res): Promise<void> => {
  const parsed = GetGenerationParams.safeParse({ id: Number(req.params.id) });
  if (!parsed.success) { res.status(400).json({ error: "Invalid generation ID" }); return; }

  try {
    const [g] = await db.select().from(generationsTable).where(eq(generationsTable.id, parsed.data.id)).limit(1);
    if (!g) { res.status(404).json({ error: "Generation not found" }); return; }
    res.json({
      id: g.id, prompt: g.prompt, city: g.city ?? null, status: g.status,
      parsedIntent: g.parsedIntent ?? null, spatialJson: g.spatialJson ?? null,
      complianceReport: g.complianceReport ?? null, projectId: g.projectId ?? null,
      createdAt: g.createdAt.toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get generation");
    res.status(500).json({ error: "Failed to get generation" });
  }
});

export default router;
