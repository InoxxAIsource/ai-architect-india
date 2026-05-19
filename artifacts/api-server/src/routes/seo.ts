import { Router } from "express";

const router = Router();

const seoPages = [
  {
    category: "house-plans",
    slug: "house-plan",
    title: "House Plans",
    description: "AI-generated house plans for Indian plots — 20x20, 30x40, 40x60 and more",
    count: 120,
  },
  {
    category: "vastu",
    slug: "vastu",
    title: "Vastu Shastra Plans",
    description: "Vastu-compliant house plans for all orientations — east, west, north, south facing",
    count: 45,
  },
  {
    category: "calculators",
    slug: "calculator",
    title: "Building Calculators",
    description: "FAR calculator, setback calculator, parking calculator for Indian cities",
    count: 18,
  },
  {
    category: "building-bylaws",
    slug: "building-bylaws",
    title: "Building Bylaws by City",
    description: "Complete building regulations and bylaws for major Indian cities",
    count: 32,
  },
  {
    category: "commercial",
    slug: "commercial",
    title: "Commercial Building Plans",
    description: "Commercial building designs — plazas, offices, retail spaces for Indian regulations",
    count: 28,
  },
  {
    category: "duplex",
    slug: "duplex",
    title: "Duplex Plans",
    description: "Modern duplex house plans with parking for Indian urban plots",
    count: 35,
  },
];

router.get("/seo/pages", (req, res) => {
  res.json(seoPages);
});

export default router;
