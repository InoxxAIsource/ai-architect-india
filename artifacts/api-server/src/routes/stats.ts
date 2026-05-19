import { Router } from "express";
import { db, projectsTable, generationsTable, regulationsTable } from "@workspace/db";
import { count, desc } from "drizzle-orm";

const router = Router();

router.get("/stats/summary", async (req, res) => {
  try {
    const [projectCount] = await db.select({ count: count() }).from(projectsTable);
    const [generationCount] = await db.select({ count: count() }).from(generationsTable);
    const [cityCount] = await db.select({ count: count() }).from(regulationsTable);

    const recentGenerations = await db
      .select()
      .from(generationsTable)
      .orderBy(desc(generationsTable.createdAt))
      .limit(3);

    const recentProjects = await db
      .select()
      .from(projectsTable)
      .orderBy(desc(projectsTable.createdAt))
      .limit(3);

    const activity = [
      ...recentGenerations.map((g) => ({
        type: "generation",
        description: `AI generated: "${g.prompt.slice(0, 60)}${g.prompt.length > 60 ? "..." : ""}"`,
        timestamp: g.createdAt.toISOString(),
      })),
      ...recentProjects.map((p) => ({
        type: "project",
        description: `Project created: ${p.name} in ${p.city}`,
        timestamp: p.createdAt.toISOString(),
      })),
    ]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 5);

    res.json({
      totalProjects: projectCount.count,
      totalGenerations: generationCount.count,
      citiesCovered: cityCount.count,
      complianceChecks: generationCount.count,
      recentActivity: activity,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get stats summary");
    res.status(500).json({ error: "Failed to get stats summary" });
  }
});

export default router;
