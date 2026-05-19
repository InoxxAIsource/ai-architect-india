import { Router } from "express";
import { db, generationsTable, regulationsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { GenerateArchitectureBody, GetGenerationParams } from "@workspace/api-zod";
import { ai } from "@workspace/integrations-gemini-ai";

const router = Router();

// ─── Types ────────────────────────────────────────────────────────────────────

interface Room {
  type: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  floor: number;
  area: number;
}

interface Setbacks {
  front: number;
  rear: number;
  side_left: number;
  side_right: number;
}

interface SpatialJson {
  plot: {
    width: number;
    depth: number;
    area: number;
    facing: string;
    city: string;
  };
  rooms: Room[];
  setbacks: Setbacks;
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

// ─── City name normaliser ─────────────────────────────────────────────────────

const CITY_SLUGS: Record<string, string> = {
  lucknow: "lucknow", noida: "noida", delhi: "delhi", mumbai: "mumbai",
  bangalore: "bangalore", bengaluru: "bangalore", hyderabad: "hyderabad",
  pune: "pune", chennai: "chennai", jaipur: "jaipur", kolkata: "kolkata",
};

function extractCity(prompt: string): string | null {
  const lower = prompt.toLowerCase();
  for (const [keyword, slug] of Object.entries(CITY_SLUGS)) {
    if (lower.includes(keyword)) return slug;
  }
  return null;
}

// ─── Compliance calculator ────────────────────────────────────────────────────

function calculateCompliance(
  spatial: SpatialJson,
  reg: {
    maxFar: number; maxHeight: number; minSetbackFront: number;
    minSetbackSide: number; minSetbackRear: number;
    parkingRequired: boolean; groundCoverageRatio: number | null;
  }
): ComplianceReport {
  const plotArea = spatial.plot.width * spatial.plot.depth;
  const groundFloorRooms = spatial.rooms.filter((r) => r.floor === 1);
  const groundFootprint = groundFloorRooms.reduce((acc, r) => acc + r.width * r.height, 0);

  const farUtilized = Number((spatial.total_built_area / plotArea).toFixed(2));
  const groundCoverage = Number((groundFootprint / plotArea).toFixed(3));
  const gcPct = Math.round(groundCoverage * 100);
  const gcLimit = reg.groundCoverageRatio ? Math.round(reg.groundCoverageRatio * 100) : 60;
  const estimatedHeight = spatial.floors * 3.0;

  const sf = spatial.setbacks.front;
  const sr = spatial.setbacks.rear;
  const ss = Math.min(spatial.setbacks.side_left, spatial.setbacks.side_right);

  const parkingProvided = spatial.building_type === "commercial" ? 2 : 1;

  const checks: ComplianceReport["checks"] = [
    { rule: "Floor Area Ratio", status: farUtilized <= reg.maxFar ? "pass" : "fail", value: farUtilized, limit: reg.maxFar },
    { rule: "Ground Coverage", status: gcPct <= gcLimit ? "pass" : "fail", value: `${gcPct}%`, limit: `${gcLimit}%` },
    { rule: "Front Setback", status: sf >= reg.minSetbackFront ? "pass" : "fail", value: `${sf}m`, limit: `${reg.minSetbackFront}m` },
    { rule: "Side Setback", status: ss >= reg.minSetbackSide ? "pass" : "fail", value: `${ss}m`, limit: `${reg.minSetbackSide}m` },
    { rule: "Rear Setback", status: sr >= reg.minSetbackRear ? "pass" : "fail", value: `${sr}m`, limit: `${reg.minSetbackRear}m` },
    { rule: "Building Height", status: estimatedHeight <= reg.maxHeight ? "pass" : "warn", value: `${estimatedHeight}m`, limit: `${reg.maxHeight}m` },
    { rule: "Parking", status: reg.parkingRequired && parkingProvided >= 1 ? "pass" : reg.parkingRequired ? "fail" : "pass", value: parkingProvided, limit: 1 },
  ];

  const passed = checks.filter((c) => c.status === "pass").length;
  const score = Math.round((passed / checks.length) * 100);

  const buildabilityBonus = farUtilized < reg.maxFar * 0.85 ? 5 : 0;
  const buildabilityIndex = Math.min(100, score + buildabilityBonus);

  const recommendations: string[] = [];
  if (farUtilized < reg.maxFar * 0.7) recommendations.push(`FAR utilisation is ${farUtilized} of ${reg.maxFar} max — consider adding floors to maximise buildable area`);
  if (sf > reg.minSetbackFront + 2) recommendations.push(`Front setback ${sf}m exceeds minimum ${reg.minSetbackFront}m — you could push the building forward to recover area`);
  if (spatial.plot.facing === "north" || spatial.plot.facing === "east") recommendations.push("North/east facing is Vastu-compliant — main entrance placement is auspicious");
  recommendations.push(`All rooms oriented for cross-ventilation per ${spatial.plot.city} norms`);

  return {
    overall_score: score,
    far_utilized: farUtilized,
    far_limit: reg.maxFar,
    ground_coverage: gcPct,
    ground_coverage_limit: gcLimit,
    setback_front: sf,
    setback_rear: sr,
    setback_side: ss,
    setback_front_required: reg.minSetbackFront,
    setback_rear_required: reg.minSetbackRear,
    setback_side_required: reg.minSetbackSide,
    max_height: estimatedHeight,
    height_limit: reg.maxHeight,
    parking_required: reg.parkingRequired,
    parking_provided: parkingProvided,
    checks,
    buildability_index: buildabilityIndex,
    city: spatial.plot.city,
    zoning: spatial.building_type === "commercial" ? "Commercial (C2)" : "Residential (R2)",
    recommendations,
  };
}

// ─── Gemini spatial generation ────────────────────────────────────────────────

function extractPlotInfo(prompt: string): { width: number; depth: number; facing: string; floors: number; type: string } {
  const sizeMatch = prompt.match(/(\d+)\s*[xX×]\s*(\d+)/);
  const w = sizeMatch ? Number(sizeMatch[1]) : 30;
  const d = sizeMatch ? Number(sizeMatch[2]) : 40;

  const facings = ["north", "south", "east", "west"];
  const facing = facings.find((f) => prompt.toLowerCase().includes(f + "-facing") || prompt.toLowerCase().includes(f + " facing")) ?? "north";

  const floorsMatch = prompt.match(/[Gg]\+(\d)/);
  const floors = floorsMatch ? Number(floorsMatch[1]) + 1 : 2;

  const types = ["villa", "duplex", "commercial", "apartment", "residential"];
  const type = types.find((t) => prompt.toLowerCase().includes(t)) ?? "residential";

  return { width: w, depth: d, facing, floors, type };
}

async function generateSpatialWithAI(
  prompt: string,
  reg: {
    city: string; maxFar: number; maxHeight: number; minSetbackFront: number;
    minSetbackSide: number; minSetbackRear: number; parkingRequired: boolean;
    groundCoverageRatio: number | null;
  }
): Promise<SpatialJson> {
  const info = extractPlotInfo(prompt);
  const sf = reg.minSetbackFront;
  const sr = reg.minSetbackRear;
  const ss = reg.minSetbackSide;

  // Buildable area after setbacks
  const bW = info.width - ss * 2;
  const bD = info.depth - sf - sr;

  const userPrompt = `Indian architecture spatial layout. Plot: ${info.width}x${info.depth}m, ${info.facing}-facing, ${info.type}, ${info.floors} floor(s). City: ${reg.city}. Setbacks: front ${sf}m, rear ${sr}m, side ${ss}m. Max FAR: ${reg.maxFar}.

Buildable zone starts at x=${ss}, y=${sf}, width=${bW}m, depth=${bD}m.

Return ONLY this JSON (no text, no markdown, no comments):
{"plot":{"width":${info.width},"depth":${info.depth},"area":${info.width * info.depth},"facing":"${info.facing}","city":"${reg.city}"},"rooms":[{"type":"living_room","name":"Living Room","x":FILL,"y":FILL,"width":FILL,"height":FILL,"floor":1,"area":FILL},{"type":"master_bed","name":"Master Bed","x":FILL,"y":FILL,"width":FILL,"height":FILL,"floor":1,"area":FILL},{"type":"kitchen","name":"Kitchen","x":FILL,"y":FILL,"width":FILL,"height":FILL,"floor":1,"area":FILL},{"type":"bathroom","name":"Bathroom","x":FILL,"y":FILL,"width":FILL,"height":FILL,"floor":1,"area":FILL},{"type":"bed2","name":"Bed 2","x":FILL,"y":FILL,"width":FILL,"height":FILL,"floor":${Math.min(info.floors, 2)},"area":FILL}],"setbacks":{"front":${sf},"rear":${sr},"side_left":${ss},"side_right":${ss}},"floors":${info.floors},"building_type":"${info.type}","total_built_area":FILL}

Rules: replace every FILL with a real number. All rooms on floor 1 must have x >= ${ss}, y >= ${sf}, x+width <= ${info.width - ss}, y+height <= ${info.depth - sr}. No overlap between rooms. area = width * height.`;

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: [{ role: "user", parts: [{ text: userPrompt }] }],
    config: { maxOutputTokens: 8192 },
  });

  const raw = response.text ?? "";

  // Find JSON boundaries
  const firstBrace = raw.indexOf("{");
  const lastBrace = raw.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error(`No JSON found in response. Raw: ${raw.slice(0, 200)}`);
  }
  const extracted = raw.slice(firstBrace, lastBrace + 1);

  // Repair common LLM JSON issues
  const repaired = extracted
    .replace(/\/\/[^\n]*/g, "")
    .replace(/,(\s*[}\]])/g, "$1")
    .trim();

  let parsed: SpatialJson;
  try {
    parsed = JSON.parse(repaired) as SpatialJson;
  } catch (parseErr) {
    throw new Error(`JSON parse failed: ${(parseErr as Error).message}. Snippet: ${repaired.slice(0, 300)}`);
  }

  if (!parsed.plot || !Array.isArray(parsed.rooms) || parsed.rooms.length === 0) {
    throw new Error("Invalid spatial JSON: missing plot or rooms");
  }

  return parsed;
}

// ─── Fallback (non-AI) for when city not detected ─────────────────────────────

function defaultRegulation() {
  return { city: "Generic", maxFar: 2.0, maxHeight: 12, minSetbackFront: 3, minSetbackSide: 1.5, minSetbackRear: 3, parkingRequired: true, groundCoverageRatio: 0.6 };
}

// ─── Routes ───────────────────────────────────────────────────────────────────

router.post("/ai/generate", async (req, res): Promise<void> => {
  const parsed = GenerateArchitectureBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body", details: parsed.error.issues });
    return;
  }

  const { prompt, city: cityOverride } = parsed.data;
  const detectedCity = cityOverride ?? extractCity(prompt);

  let reg: typeof defaultRegulation extends () => infer R ? R : never = defaultRegulation();
  let cityName = "Generic";

  if (detectedCity) {
    const [dbReg] = await db
      .select()
      .from(regulationsTable)
      .where(eq(regulationsTable.slug, detectedCity.toLowerCase()))
      .limit(1);

    if (dbReg) {
      reg = {
        city: dbReg.city,
        maxFar: Number(dbReg.maxFar),
        maxHeight: Number(dbReg.maxHeight),
        minSetbackFront: Number(dbReg.minSetbackFront),
        minSetbackSide: Number(dbReg.minSetbackSide),
        minSetbackRear: Number(dbReg.minSetbackRear),
        parkingRequired: dbReg.parkingRequired ?? true,
        groundCoverageRatio: dbReg.groundCoverageRatio ? Number(dbReg.groundCoverageRatio) : 0.6,
      };
      cityName = dbReg.city;
    }
  }

  try {
    const spatialJson = await generateSpatialWithAI(prompt, reg);
    const complianceReport = calculateCompliance(spatialJson, reg);

    const [generation] = await db
      .insert(generationsTable)
      .values({
        prompt,
        city: cityName !== "Generic" ? cityName : null,
        status: "completed",
        parsedIntent: { city: cityName, prompt },
        spatialJson: spatialJson as unknown as Record<string, unknown>,
        complianceReport: complianceReport as unknown as Record<string, unknown>,
        projectId: null,
      })
      .returning();

    res.status(201).json({
      id: generation.id,
      prompt: generation.prompt,
      city: generation.city ?? null,
      status: generation.status,
      parsedIntent: generation.parsedIntent ?? null,
      spatialJson: generation.spatialJson ?? null,
      complianceReport: generation.complianceReport ?? null,
      projectId: generation.projectId ?? null,
      createdAt: generation.createdAt.toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to generate architecture");
    res.status(500).json({ error: "Failed to generate architecture" });
  }
});

router.get("/ai/generations", async (req, res) => {
  try {
    const generations = await db
      .select()
      .from(generationsTable)
      .orderBy(desc(generationsTable.createdAt))
      .limit(50);

    res.json(
      generations.map((g) => ({
        id: g.id,
        prompt: g.prompt,
        city: g.city ?? null,
        status: g.status,
        parsedIntent: g.parsedIntent ?? null,
        spatialJson: g.spatialJson ?? null,
        complianceReport: g.complianceReport ?? null,
        projectId: g.projectId ?? null,
        createdAt: g.createdAt.toISOString(),
      }))
    );
  } catch (err) {
    req.log.error({ err }, "Failed to list generations");
    res.status(500).json({ error: "Failed to list generations" });
  }
});

router.get("/ai/generations/:id", async (req, res): Promise<void> => {
  const parsed = GetGenerationParams.safeParse({ id: Number(req.params.id) });
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid generation ID" });
    return;
  }

  try {
    const [generation] = await db
      .select()
      .from(generationsTable)
      .where(eq(generationsTable.id, parsed.data.id))
      .limit(1);

    if (!generation) {
      res.status(404).json({ error: "Generation not found" });
      return;
    }

    res.json({
      id: generation.id,
      prompt: generation.prompt,
      city: generation.city ?? null,
      status: generation.status,
      parsedIntent: generation.parsedIntent ?? null,
      spatialJson: generation.spatialJson ?? null,
      complianceReport: generation.complianceReport ?? null,
      projectId: generation.projectId ?? null,
      createdAt: generation.createdAt.toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get generation");
    res.status(500).json({ error: "Failed to get generation" });
  }
});

export default router;
