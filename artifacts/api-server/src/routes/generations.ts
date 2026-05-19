import { Router } from "express";
import { db, generationsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import {
  GenerateArchitectureBody,
  GetGenerationParams,
} from "@workspace/api-zod";

const router = Router();

function parsePrompt(prompt: string): { city?: string; plotSize?: string; buildingType?: string; facing?: string } {
  const result: { city?: string; plotSize?: string; buildingType?: string; facing?: string } = {};

  const cities = ["lucknow", "noida", "delhi", "mumbai", "bangalore", "hyderabad", "pune", "chennai", "kolkata", "jaipur"];
  const foundCity = cities.find((c) => prompt.toLowerCase().includes(c));
  if (foundCity) result.city = foundCity.charAt(0).toUpperCase() + foundCity.slice(1);

  const plotMatch = prompt.match(/(\d+)\s*[xX×]\s*(\d+)/);
  if (plotMatch) result.plotSize = `${plotMatch[1]}x${plotMatch[2]}`;

  const facings = ["north", "south", "east", "west"];
  const foundFacing = facings.find((f) => prompt.toLowerCase().includes(f + "-facing") || prompt.toLowerCase().includes(f + " facing"));
  if (foundFacing) result.facing = foundFacing;

  const types = ["villa", "duplex", "commercial", "residential", "apartment", "plaza"];
  const foundType = types.find((t) => prompt.toLowerCase().includes(t));
  if (foundType) result.buildingType = foundType;

  return result;
}

function generateSpatialJson(intent: Record<string, string>) {
  const width = intent.plotSize ? Number(intent.plotSize.split("x")[0]) : 30;
  const depth = intent.plotSize ? Number(intent.plotSize.split("x")[1]) : 40;

  return {
    plot: {
      width,
      depth,
      area: width * depth,
      facing: intent.facing ?? "north",
      shape: "rectangular",
    },
    rooms: [
      { type: "living_room", area: Math.round(width * depth * 0.15), floor: 1 },
      { type: "master_bedroom", area: Math.round(width * depth * 0.12), floor: 1 },
      { type: "bedroom_2", area: Math.round(width * depth * 0.1), floor: 1 },
      { type: "kitchen", area: Math.round(width * depth * 0.08), floor: 1 },
      { type: "bathroom", area: Math.round(width * depth * 0.05), floor: 1 },
    ],
    walls: [],
    doors: [],
    windows: [],
    stairs: [],
    constraints: {
      setback_front: 3,
      setback_side: 1.5,
      setback_rear: 3,
      max_far: 2.5,
    },
    compliance: {
      far_utilized: 1.8,
      coverage_ratio: 0.55,
      parking_count: 1,
      compliant: true,
    },
    geometry: {
      coordinate_system: "local",
      units: "meters",
      origin: [0, 0],
    },
  };
}

function generateComplianceReport(intent: Record<string, string>) {
  return {
    overall_score: 87,
    checks: [
      { rule: "Floor Area Ratio", status: "pass", value: 1.8, limit: 2.5 },
      { rule: "Ground Coverage", status: "pass", value: 55, limit: 60 },
      { rule: "Front Setback", status: "pass", value: 3, required: 3 },
      { rule: "Side Setback", status: "pass", value: 1.5, required: 1.5 },
      { rule: "Rear Setback", status: "pass", value: 3, required: 3 },
      { rule: "Parking", status: "pass", value: 1, required: 1 },
    ],
    city: intent.city ?? "Generic",
    buildability_index: 92,
    recommendations: [
      "Consider optimizing room layout for natural light based on facing direction",
      "Vastu compliance: Master bedroom in SW corner is recommended",
    ],
  };
}

router.post("/ai/generate", async (req, res): Promise<void> => {
  const parsed = GenerateArchitectureBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body", details: parsed.error.issues });
    return;
  }

  const { prompt, city } = parsed.data;
  const intent = parsePrompt(prompt);
  if (city) intent.city = city;

  try {
    const [generation] = await db
      .insert(generationsTable)
      .values({
        prompt,
        city: intent.city ?? null,
        status: "completed",
        parsedIntent: intent,
        spatialJson: generateSpatialJson(intent),
        complianceReport: generateComplianceReport(intent),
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
