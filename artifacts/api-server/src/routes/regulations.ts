import { Router } from "express";
import { db, regulationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { GetCityRegulationsParams } from "@workspace/api-zod";

const router = Router();

router.get("/regulations", async (req, res) => {
  try {
    const cities = await db
      .select({
        city: regulationsTable.city,
        state: regulationsTable.state,
        slug: regulationsTable.slug,
      })
      .from(regulationsTable)
      .orderBy(regulationsTable.city);

    res.json(cities);
  } catch (err) {
    req.log.error({ err }, "Failed to list cities");
    res.status(500).json({ error: "Failed to list cities" });
  }
});

router.get("/regulations/:city", async (req, res): Promise<void> => {
  const parsed = GetCityRegulationsParams.safeParse({ city: req.params.city });
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid city parameter" });
    return;
  }

  try {
    const [reg] = await db
      .select()
      .from(regulationsTable)
      .where(eq(regulationsTable.slug, parsed.data.city.toLowerCase()))
      .limit(1);

    if (!reg) {
      res.status(404).json({ error: "City regulations not found" });
      return;
    }

    res.json({
      city: reg.city,
      state: reg.state,
      maxFar: Number(reg.maxFar),
      maxHeight: Number(reg.maxHeight),
      minSetbackFront: Number(reg.minSetbackFront),
      minSetbackSide: Number(reg.minSetbackSide),
      minSetbackRear: Number(reg.minSetbackRear),
      parkingRequired: reg.parkingRequired,
      parkingRatio: reg.parkingRatio ? Number(reg.parkingRatio) : null,
      groundCoverageRatio: reg.groundCoverageRatio ? Number(reg.groundCoverageRatio) : null,
      notes: reg.notes ?? null,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get city regulations");
    res.status(500).json({ error: "Failed to get city regulations" });
  }
});

export default router;
