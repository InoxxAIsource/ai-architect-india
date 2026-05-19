import { Layout } from "@/components/layout";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { useGetStatsSummary, useListCities } from "@workspace/api-client-react";
import { useAuth } from "@workspace/replit-auth-web";
import { ArrowRight, Zap, Layers, Shield, Box } from "lucide-react";

const FEATURES = [
  { icon: Zap, title: "AI Generation Engine", desc: "Natural language to spatial JSON in seconds" },
  { icon: Layers, title: "Buildability Intelligence", desc: "FAR, setbacks, coverage — computed instantly" },
  { icon: Shield, title: "Bylaw Compliance", desc: "10 Indian cities, real building regulations" },
  { icon: Box, title: "Spatial Reasoning", desc: "Procedural floor plans with room-level accuracy" },
];

export default function Home() {
  const { data: stats } = useGetStatsSummary({ query: { queryKey: ["stats"] } });
  const { data: cities } = useListCities({ query: { queryKey: ["cities"] } });
  const { isAuthenticated } = useAuth();

  return (
    <Layout hideNav>
      <div className="relative min-h-screen w-full flex flex-col overflow-hidden">
        {/* Navbar overlay */}
        <div className="absolute top-0 left-0 right-0 p-6 flex justify-between items-center z-50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-primary flex items-center justify-center text-primary-foreground font-mono font-bold text-lg">A</div>
            <span className="font-mono font-bold tracking-tight text-lg text-primary">AI ARCHITECT INDIA</span>
          </div>
          <div className="flex items-center gap-6 font-mono text-sm uppercase tracking-widest">
            <Link href="/workspace" className="text-muted-foreground hover:text-primary transition-colors">Workspace</Link>
            <Link href="/projects" className="text-muted-foreground hover:text-primary transition-colors">Projects</Link>
            {isAuthenticated ? (
              <Link href="/workspace" className="bg-primary text-primary-foreground px-4 py-1.5 text-xs hover:bg-primary/90 transition-colors">
                Open OS
              </Link>
            ) : (
              <Link href="/login" className="border border-primary text-primary px-4 py-1.5 text-xs hover:bg-primary/10 transition-colors">
                Sign In
              </Link>
            )}
          </div>
        </div>

        {/* Hero */}
        <div className="flex-1 flex flex-col items-center justify-center px-4 pt-24 pb-8">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, ease: "easeOut" }}
            className="max-w-5xl w-full flex flex-col items-center text-center z-10 space-y-12"
          >
            <div className="space-y-6">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.1 }}
                className="inline-flex items-center justify-center gap-2 px-3 py-1 bg-primary/10 border border-primary/30 text-primary font-mono text-xs uppercase tracking-widest"
              >
                <Zap className="w-3 h-3" />
                <span>Computational OS for the Built Environment</span>
              </motion.div>
              <h1 className="text-5xl md:text-7xl font-sans font-bold tracking-tight leading-[1.08] text-foreground">
                Describe Land.<br />
                <span className="text-primary">Generate Buildability.</span>
              </h1>
              <p className="text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto font-sans">
                Enter plot dimensions and requirements in natural language. Instantly calculate FAR, setbacks, and generate compliant spatial layouts for any Indian city.
              </p>
            </div>

            {/* Prompt CTA */}
            <div className="w-full max-w-2xl bg-card border border-border shadow-2xl p-2 relative group">
              <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
              <div className="flex flex-col md:flex-row gap-2">
                <input
                  type="text"
                  readOnly
                  placeholder="E.g., 30x40 north-facing plot in Lucknow for a G+2 residential building…"
                  className="flex-1 bg-background border border-border px-4 py-4 font-mono text-sm text-foreground focus:outline-none cursor-pointer"
                  onClick={() => { window.location.href = "/workspace"; }}
                />
                <Link
                  href="/workspace"
                  className="bg-primary text-primary-foreground font-mono font-bold uppercase tracking-widest px-8 py-4 flex items-center justify-center gap-2 hover:bg-primary/90 transition-colors whitespace-nowrap"
                >
                  {isAuthenticated ? "Open Workspace" : "Try Now"} <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>

            {/* Stats */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.4 }}
              className="grid grid-cols-2 md:grid-cols-4 gap-6 w-full pt-12 border-t border-border/50"
            >
              {[
                { val: stats?.totalProjects ?? "0", label: "Projects Analyzed" },
                { val: stats?.totalGenerations ?? "0", label: "AI Generations" },
                { val: stats?.citiesCovered ?? "0", label: "Cities Covered" },
                { val: stats?.complianceChecks ?? "0", label: "Compliance Checks", accent: true },
              ].map(({ val, label, accent }) => (
                <div key={label} className="flex flex-col items-center text-center space-y-2">
                  <span className={`font-mono text-3xl font-bold ${accent ? "text-primary" : "text-foreground"}`}>{val}</span>
                  <span className={`font-mono text-xs uppercase tracking-wider ${accent ? "text-primary" : "text-muted-foreground"}`}>{label}</span>
                </div>
              ))}
            </motion.div>
          </motion.div>
        </div>

        {/* Features */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="px-6 pb-10 z-10"
        >
          <div className="max-w-5xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-3">
            {FEATURES.map(({ icon: Icon, title, desc }, i) => (
              <motion.div
                key={title}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.6 + i * 0.08 }}
                className="border border-border bg-card/50 p-4 space-y-2 hover:border-primary transition-colors group"
              >
                <Icon className="w-5 h-5 text-primary group-hover:scale-110 transition-transform" />
                <p className="font-sans text-sm font-semibold text-foreground">{title}</p>
                <p className="font-sans text-xs text-muted-foreground">{desc}</p>
              </motion.div>
            ))}
          </div>
        </motion.div>

        {/* City coverage strip */}
        {cities && cities.length > 0 && (
          <div className="border-t border-border/40 bg-card/30 px-6 py-4 z-10">
            <div className="max-w-5xl mx-auto flex items-center gap-4 overflow-x-auto">
              <span className="font-mono text-xs text-muted-foreground uppercase tracking-widest shrink-0">Bylaws:</span>
              {cities.map((c) => (
                <Link
                  key={c.slug}
                  href={`/regulations/${c.slug}`}
                  className="font-mono text-xs text-muted-foreground hover:text-primary transition-colors shrink-0"
                >
                  {c.city}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Coordinate indicators */}
        <div className="absolute top-1/3 left-8 font-mono text-xs text-muted-foreground/40 rotate-90 origin-left z-0">X: 28.6139  Y: 77.2090</div>
        <div className="absolute bottom-1/3 right-8 font-mono text-xs text-muted-foreground/40 -rotate-90 origin-right z-0">LAT: 12.9716  LNG: 77.5946</div>
      </div>
    </Layout>
  );
}
