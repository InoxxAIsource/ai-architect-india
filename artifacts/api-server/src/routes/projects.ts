import { Router } from "express";
import { db, projectsTable } from "@workspace/db";
import { eq, desc, count, sql } from "drizzle-orm";
import {
  CreateProjectBody,
  UpdateProjectBody,
  GetProjectParams,
  UpdateProjectParams,
  DeleteProjectParams,
} from "@workspace/api-zod";

const router = Router();

router.get("/projects", async (req, res) => {
  try {
    const projects = await db
      .select()
      .from(projectsTable)
      .orderBy(desc(projectsTable.createdAt));

    const mapped = projects.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description ?? null,
      city: p.city,
      plotWidth: Number(p.plotWidth),
      plotDepth: Number(p.plotDepth),
      plotArea: Number(p.plotArea),
      buildingType: p.buildingType,
      floors: p.floors ?? null,
      facing: p.facing ?? null,
      status: p.status,
      spatialJson: p.spatialJson ?? null,
      complianceScore: p.complianceScore ? Number(p.complianceScore) : null,
      farUtilized: p.farUtilized ? Number(p.farUtilized) : null,
      createdAt: p.createdAt.toISOString(),
    }));

    res.json(mapped);
  } catch (err) {
    req.log.error({ err }, "Failed to list projects");
    res.status(500).json({ error: "Failed to list projects" });
  }
});

router.post("/projects", async (req, res): Promise<void> => {
  const parsed = CreateProjectBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body", details: parsed.error.issues });
    return;
  }

  const { name, description, city, plotWidth, plotDepth, buildingType, floors, facing } = parsed.data;
  const plotArea = plotWidth * plotDepth;

  try {
    const [project] = await db
      .insert(projectsTable)
      .values({
        name,
        description: description ?? null,
        city,
        plotWidth: String(plotWidth),
        plotDepth: String(plotDepth),
        plotArea: String(plotArea),
        buildingType,
        floors: floors ?? null,
        facing: facing ?? null,
        status: "draft",
      })
      .returning();

    res.status(201).json({
      id: project.id,
      name: project.name,
      description: project.description ?? null,
      city: project.city,
      plotWidth: Number(project.plotWidth),
      plotDepth: Number(project.plotDepth),
      plotArea: Number(project.plotArea),
      buildingType: project.buildingType,
      floors: project.floors ?? null,
      facing: project.facing ?? null,
      status: project.status,
      spatialJson: project.spatialJson ?? null,
      complianceScore: null,
      farUtilized: null,
      createdAt: project.createdAt.toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to create project");
    res.status(500).json({ error: "Failed to create project" });
  }
});

router.get("/projects/:id", async (req, res): Promise<void> => {
  const parsed = GetProjectParams.safeParse({ id: Number(req.params.id) });
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid project ID" });
    return;
  }

  try {
    const [project] = await db
      .select()
      .from(projectsTable)
      .where(eq(projectsTable.id, parsed.data.id))
      .limit(1);

    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }

    res.json({
      id: project.id,
      name: project.name,
      description: project.description ?? null,
      city: project.city,
      plotWidth: Number(project.plotWidth),
      plotDepth: Number(project.plotDepth),
      plotArea: Number(project.plotArea),
      buildingType: project.buildingType,
      floors: project.floors ?? null,
      facing: project.facing ?? null,
      status: project.status,
      spatialJson: project.spatialJson ?? null,
      complianceScore: project.complianceScore ? Number(project.complianceScore) : null,
      farUtilized: project.farUtilized ? Number(project.farUtilized) : null,
      createdAt: project.createdAt.toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get project");
    res.status(500).json({ error: "Failed to get project" });
  }
});

router.patch("/projects/:id", async (req, res): Promise<void> => {
  const paramsParsed = UpdateProjectParams.safeParse({ id: Number(req.params.id) });
  if (!paramsParsed.success) {
    res.status(400).json({ error: "Invalid project ID" });
    return;
  }

  const bodyParsed = UpdateProjectBody.safeParse(req.body);
  if (!bodyParsed.success) {
    res.status(400).json({ error: "Invalid request body", details: bodyParsed.error.issues });
    return;
  }

  try {
    const [project] = await db
      .update(projectsTable)
      .set({
        ...bodyParsed.data,
        updatedAt: new Date(),
      })
      .where(eq(projectsTable.id, paramsParsed.data.id))
      .returning();

    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }

    res.json({
      id: project.id,
      name: project.name,
      description: project.description ?? null,
      city: project.city,
      plotWidth: Number(project.plotWidth),
      plotDepth: Number(project.plotDepth),
      plotArea: Number(project.plotArea),
      buildingType: project.buildingType,
      floors: project.floors ?? null,
      facing: project.facing ?? null,
      status: project.status,
      spatialJson: project.spatialJson ?? null,
      complianceScore: project.complianceScore ? Number(project.complianceScore) : null,
      farUtilized: project.farUtilized ? Number(project.farUtilized) : null,
      createdAt: project.createdAt.toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to update project");
    res.status(500).json({ error: "Failed to update project" });
  }
});

router.delete("/projects/:id", async (req, res): Promise<void> => {
  const parsed = DeleteProjectParams.safeParse({ id: Number(req.params.id) });
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid project ID" });
    return;
  }

  try {
    const result = await db
      .delete(projectsTable)
      .where(eq(projectsTable.id, parsed.data.id))
      .returning({ id: projectsTable.id });

    if (result.length === 0) {
      res.status(404).json({ error: "Project not found" });
      return;
    }

    res.status(204).send();
  } catch (err) {
    req.log.error({ err }, "Failed to delete project");
    res.status(500).json({ error: "Failed to delete project" });
  }
});

export default router;
