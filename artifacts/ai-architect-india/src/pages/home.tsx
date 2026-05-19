import { Layout } from "@/components/layout";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { useGetStatsSummary, useListCities } from "@workspace/api-client-react";
import { ArrowRight, Box, Ruler, FileText, Zap } from "lucide-react";

export default function Home() {
  const { data: stats } = useGetStatsSummary({ query: { queryKey: ["stats"] } });
  const { data: cities } = useListCities({ query: { queryKey: ["cities"] } });

  return (
    <Layout hideNav>
      <div className="relative min-h-screen w-full flex flex-col items-center justify-center px-4 overflow-hidden">
        {/* Nav overlay */}
        <div className="absolute top-0 left-0 right-0 p-6 flex justify-between items-center z-50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-primary flex items-center justify-center text-primary-foreground font-mono font-bold text-lg">A</div>
            <span className="font-mono font-bold tracking-tight text-lg text-primary">AI ARCHITECT INDIA</span>
          </div>
          <div className="flex items-center gap-6 font-mono text-sm uppercase tracking-widest">
            <Link href="/workspace" className="text-muted-foreground hover:text-primary transition-colors">Workspace</Link>
            <Link href="/projects" className="text-muted-foreground hover:text-primary transition-colors">Projects</Link>
          </div>
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="max-w-4xl w-full flex flex-col items-center text-center z-10 space-y-12"
        >
          <div className="space-y-6">
            <div className="inline-flex items-center justify-center gap-2 px-3 py-1 bg-primary/10 border border-primary/30 text-primary font-mono text-xs uppercase tracking-widest">
              <Zap className="w-3 h-3" />
              <span>Computational OS for the Built Environment</span>
            </div>
            <h1 className="text-5xl md:text-7xl font-sans font-bold tracking-tight leading-tight text-foreground">
              Describe Land.<br />
              <span className="text-primary">Generate Buildability.</span>
            </h1>
            <p className="text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto font-sans">
              Enter plot dimensions and requirements in natural language. Our spatial intelligence engine instantly calculates FAR, setbacks, and procedurally generates compliant architectural layouts.
            </p>
          </div>

          <div className="w-full max-w-2xl bg-card border border-border shadow-2xl p-2 relative group">
            <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
            <div className="flex flex-col md:flex-row gap-2">
              <input 
                type="text" 
                placeholder="E.g., 40x60 ft plot in Bangalore for a mixed-use commercial building..."
                className="flex-1 bg-background border border-border px-4 py-4 font-mono text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
                disabled
              />
              <Link href="/workspace" className="bg-primary text-primary-foreground font-mono font-bold uppercase tracking-widest px-8 py-4 flex items-center justify-center gap-2 hover:bg-primary/90 transition-colors">
                Generate <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 w-full pt-12 border-t border-border/50">
            <div className="flex flex-col items-center text-center space-y-2">
              <span className="font-mono text-3xl text-foreground font-bold">{stats?.totalProjects ?? "0"}</span>
              <span className="font-mono text-xs text-muted-foreground uppercase tracking-wider">Projects Analyzed</span>
            </div>
            <div className="flex flex-col items-center text-center space-y-2">
              <span className="font-mono text-3xl text-foreground font-bold">{stats?.totalGenerations ?? "0"}</span>
              <span className="font-mono text-xs text-muted-foreground uppercase tracking-wider">AI Generations</span>
            </div>
            <div className="flex flex-col items-center text-center space-y-2">
              <span className="font-mono text-3xl text-foreground font-bold">{stats?.citiesCovered ?? "0"}</span>
              <span className="font-mono text-xs text-muted-foreground uppercase tracking-wider">Cities Covered</span>
            </div>
            <div className="flex flex-col items-center text-center space-y-2">
              <span className="font-mono text-3xl text-primary font-bold">{stats?.complianceChecks ?? "0"}</span>
              <span className="font-mono text-xs text-primary uppercase tracking-wider">Compliance Checks</span>
            </div>
          </div>
        </motion.div>

        {/* Floating coordinate indicators */}
        <div className="absolute top-1/4 left-10 font-mono text-xs text-muted-foreground/50 rotate-90 origin-left">
          X: 23.44521, Y: 45.22100
        </div>
        <div className="absolute bottom-1/4 right-10 font-mono text-xs text-muted-foreground/50 -rotate-90 origin-right">
          LAT: 12.9716, LNG: 77.5946
        </div>
      </div>
    </Layout>
  );
}
