import { Layout } from "@/components/layout";
import { useListSeoPages, useListCities, getListSeoPagesQueryKey, getListCitiesQueryKey } from "@workspace/api-client-react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Loader2, ArrowRight, Globe, Search } from "lucide-react";

const SEO_EXAMPLES = [
  { slug: "house-plan/20x20", label: "20×20 House Plan" },
  { slug: "house-plan/30x40-duplex", label: "30×40 Duplex Plan" },
  { slug: "calculator/far", label: "FAR Calculator" },
  { slug: "calculator/setback", label: "Setback Calculator" },
  { slug: "vastu/east-facing", label: "East Facing Vastu" },
  { slug: "vastu/north-facing", label: "North Facing Vastu" },
];

export default function SeoHub() {
  const { data: pages, isLoading } = useListSeoPages({ query: { queryKey: getListSeoPagesQueryKey() } });
  const { data: cities } = useListCities({ query: { queryKey: getListCitiesQueryKey() } });

  return (
    <Layout>
      <div className="flex-1 overflow-y-auto p-8">
        <div className="max-w-6xl mx-auto space-y-10">
          {/* Header */}
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 font-mono text-xs text-primary uppercase tracking-widest border border-primary/30 px-3 py-1">
              <Globe className="w-3 h-3" />
              SEO Intelligence Hub
            </div>
            <h1 className="font-sans text-3xl font-bold text-foreground">Content Architecture</h1>
            <p className="font-sans text-muted-foreground max-w-2xl">
              Programmatic SEO infrastructure for AI-driven architecture discovery. Optimized for Google, ChatGPT Search, Perplexity, and Gemini AI Overviews.
            </p>
          </div>

          {/* Page categories */}
          {isLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-6 h-6 text-primary animate-spin" />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {pages?.map((page, i) => (
                <motion.div
                  key={page.slug}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.05 }}
                  data-testid={`card-seo-${page.slug}`}
                  className="border border-border bg-card p-5 space-y-3 hover:border-primary transition-colors group"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-sans font-semibold text-foreground group-hover:text-primary transition-colors">{page.title}</h3>
                      <p className="font-mono text-xs text-muted-foreground mt-1">/{page.slug}/*</p>
                    </div>
                    <span className="font-mono text-xs px-2 py-0.5 bg-primary/10 text-primary border border-primary/30">
                      {page.count} pages
                    </span>
                  </div>
                  <p className="font-sans text-sm text-muted-foreground">{page.description}</p>
                </motion.div>
              ))}
            </div>
          )}

          {/* City bylaws section */}
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Search className="w-4 h-4 text-primary" />
              <h2 className="font-mono text-sm font-bold uppercase tracking-widest text-primary">City Building Bylaws</h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
              {cities?.map((city) => (
                <Link
                  key={city.slug}
                  href={`/regulations/${city.slug}`}
                  data-testid={`link-seo-city-${city.slug}`}
                  className="flex items-center justify-between border border-border bg-card px-4 py-3 font-mono text-sm text-muted-foreground hover:border-primary hover:text-foreground transition-colors group"
                >
                  {city.city}
                  <ArrowRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                </Link>
              ))}
            </div>
          </div>

          {/* SEO page examples */}
          <div className="border border-border bg-card p-6 space-y-4">
            <h2 className="font-mono text-xs font-bold uppercase tracking-widest text-primary">Programmatic SEO Routes</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {SEO_EXAMPLES.map((ex) => (
                <div key={ex.slug} className="flex items-center gap-3 py-2 px-3 border border-border/50 font-mono text-xs">
                  <span className="text-muted-foreground/40">/</span>
                  <span className="text-cyan-400">{ex.slug}</span>
                  <span className="ml-auto text-muted-foreground/60">{ex.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
