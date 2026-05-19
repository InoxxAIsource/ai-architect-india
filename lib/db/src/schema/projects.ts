import { pgTable, text, serial, timestamp, numeric, integer, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const projectsTable = pgTable("projects", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  city: text("city").notNull(),
  plotWidth: numeric("plot_width", { precision: 10, scale: 2 }).notNull(),
  plotDepth: numeric("plot_depth", { precision: 10, scale: 2 }).notNull(),
  plotArea: numeric("plot_area", { precision: 10, scale: 2 }).notNull(),
  buildingType: text("building_type").notNull().default("residential"),
  floors: integer("floors"),
  facing: text("facing"),
  status: text("status").notNull().default("draft"),
  spatialJson: jsonb("spatial_json"),
  complianceScore: numeric("compliance_score", { precision: 5, scale: 2 }),
  farUtilized: numeric("far_utilized", { precision: 5, scale: 2 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertProjectSchema = createInsertSchema(projectsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertProject = z.infer<typeof insertProjectSchema>;
export type Project = typeof projectsTable.$inferSelect;
