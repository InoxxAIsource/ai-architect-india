import { pgTable, text, serial, timestamp, numeric, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const regulationsTable = pgTable("regulations", {
  id: serial("id").primaryKey(),
  city: text("city").notNull(),
  state: text("state").notNull(),
  slug: text("slug").notNull().unique(),
  maxFar: numeric("max_far", { precision: 5, scale: 2 }).notNull(),
  maxHeight: numeric("max_height", { precision: 6, scale: 2 }).notNull(),
  minSetbackFront: numeric("min_setback_front", { precision: 5, scale: 2 }).notNull(),
  minSetbackSide: numeric("min_setback_side", { precision: 5, scale: 2 }).notNull(),
  minSetbackRear: numeric("min_setback_rear", { precision: 5, scale: 2 }).notNull(),
  parkingRequired: boolean("parking_required").notNull().default(true),
  parkingRatio: numeric("parking_ratio", { precision: 5, scale: 2 }),
  groundCoverageRatio: numeric("ground_coverage_ratio", { precision: 5, scale: 2 }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertRegulationSchema = createInsertSchema(regulationsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertRegulation = z.infer<typeof insertRegulationSchema>;
export type Regulation = typeof regulationsTable.$inferSelect;
