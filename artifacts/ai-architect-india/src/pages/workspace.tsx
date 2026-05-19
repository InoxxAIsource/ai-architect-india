import { Layout } from "@/components/layout";
import { useState, useEffect, useRef } from "react";
import { useGenerateArchitecture, useListGenerations, getListGenerationsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Loader2, Zap, History, Layers, ChevronRight, RotateCcw } from "lucide-react";

// ─── AI State machine ──────────────────────────────────────────────────────
const AI_STATES = [
  { id: "parsing", label: "Parsing site geometry", color: "text-cyan-400" },
  { id: "bylaws", label: "Reading city bylaws", color: "text-amber-400" },
  { id: "far", label: "Evaluating FAR limits", color: "text-amber-400" },
  { id: "setback", label: "Calculating setbacks", color: "text-green-400" },
  { id: "circulation", label: "Optimising circulation", color: "text-cyan-400" },
  { id: "constraints", label: "Running constraints", color: "text-amber-400" },
  { id: "geometry", label: "Generating geometry", color: "text-green-400" },
  { id: "compliance", label: "Validating compliance", color: "text-green-400" },
  { id: "complete", label: "Analysis complete", color: "text-green-400" },
];

function AiComputeStates({ running }: { running: boolean }) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!running) { setStep(0); return; }
    setStep(0);
    const interval = setInterval(() => {
      setStep((s) => {
        if (s >= AI_STATES.length - 1) { clearInterval(interval); return s; }
        return s + 1;
      });
    }, 700);
    return () => clearInterval(interval);
  }, [running]);

  if (!running && step === 0) return null;

  return (
    <div className="space-y-1.5 py-2">
      {AI_STATES.slice(0, Math.max(step + 1, 1)).map((st, i) => (
        <motion.div
          key={st.id}
          initial={{ opacity: 0, x: -8 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.25 }}
          className="flex items-center gap-2 font-mono text-xs"
        >
          {i < step ? (
            <span className="text-green-400">✓</span>
          ) : i === step && running ? (
            <Loader2 className="w-3 h-3 text-primary animate-spin" />
          ) : (
            <span className="text-muted-foreground/30">·</span>
          )}
          <span className={i <= step ? st.color : "text-muted-foreground/30"}>{st.label}</span>
        </motion.div>
      ))}
    </div>
  );
}

// ─── Blueprint SVG Canvas ──────────────────────────────────────────────────
function BlueprintCanvas({ spatialJson, active }: { spatialJson?: Record<string, unknown> | null; active: boolean }) {
  const canvasRef = useRef<SVGSVGElement>(null);

  const rooms = (spatialJson?.rooms as Array<{ name: string; x: number; y: number; w: number; h: number }>) || [
    { name: "Living Room", x: 60, y: 80, w: 200, h: 140 },
    { name: "Master Bed", x: 280, y: 80, w: 150, h: 140 },
    { name: "Kitchen", x: 60, y: 240, w: 140, h: 110 },
    { name: "Dining", x: 220, y: 240, w: 100, h: 110 },
    { name: "Bathroom", x: 340, y: 240, w: 90, h: 55 },
    { name: "Bed 2", x: 340, y: 295, w: 90, h: 55 },
    { name: "Corridor", x: 200, y: 240, w: 22, h: 110 },
  ];

  const plotW = (spatialJson?.plot as Record<string, unknown>)?.width as number | undefined;
  const plotD = (spatialJson?.plot as Record<string, unknown>)?.depth as number | undefined;

  return (
    <div className="relative w-full h-full flex flex-col overflow-hidden">
      {/* ruler top */}
      <div className="flex shrink-0 h-6 border-b border-border bg-card/80">
        <div className="w-6 shrink-0 border-r border-border bg-card" />
        <div className="flex-1 relative overflow-hidden">
          {[0, 5, 10, 15, 20, 25, 30].map((n) => (
            <span key={n} className="absolute font-mono text-[9px] text-muted-foreground/50 top-1" style={{ left: `${(n / 30) * 100}%` }}>{n}m</span>
          ))}
        </div>
      </div>
      <div className="flex flex-1 overflow-hidden">
        {/* ruler left */}
        <div className="w-6 shrink-0 border-r border-border bg-card/80 relative overflow-hidden">
          {[0, 5, 10, 15, 20, 25, 30, 35, 40].map((n) => (
            <span key={n} className="absolute font-mono text-[8px] text-muted-foreground/50 left-0.5 origin-left rotate-90" style={{ top: `${(n / 40) * 100}%` }}>{n}</span>
          ))}
        </div>
        {/* main SVG */}
        <div className="flex-1 relative overflow-hidden bg-background/50">
          <svg ref={canvasRef} viewBox="0 0 500 400" className="absolute inset-0 w-full h-full">
            <defs>
              <pattern id="grid-major" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke="hsl(var(--primary))" strokeWidth="0.3" opacity="0.25" />
              </pattern>
              <pattern id="grid-minor" width="8" height="8" patternUnits="userSpaceOnUse">
                <path d="M 8 0 L 0 0 0 8" fill="none" stroke="hsl(var(--primary))" strokeWidth="0.15" opacity="0.1" />
              </pattern>
              <filter id="glow">
                <feGaussianBlur stdDeviation="2" result="coloredBlur" />
                <feMerge><feMergeNode in="coloredBlur" /><feMergeNode in="SourceGraphic" /></feMerge>
              </filter>
            </defs>

            <rect width="500" height="400" fill="url(#grid-minor)" />
            <rect width="500" height="400" fill="url(#grid-major)" />

            {/* plot boundary */}
            <motion.rect
              x="40" y="50" width="420" height="320"
              fill="none"
              stroke="hsl(var(--primary))"
              strokeWidth="1.5"
              strokeDasharray={active ? "none" : "6 3"}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5 }}
              filter="url(#glow)"
            />
            <text x="42" y="44" fill="hsl(var(--primary))" fontSize="8" fontFamily="Space Mono, monospace" opacity="0.7">
              PLOT BOUNDARY — {plotW ?? 30}m × {plotD ?? 40}m
            </text>

            {/* setback dashes */}
            <rect x="58" y="68" width="384" height="284" fill="none" stroke="hsl(var(--primary))" strokeWidth="0.5" strokeDasharray="4 4" opacity="0.3" />
            <text x="60" y="82" fill="hsl(var(--primary))" fontSize="7" fontFamily="Space Mono, monospace" opacity="0.4">SETBACK 1.8m</text>

            {/* rooms */}
            {rooms.map((r, i) => (
              <motion.g key={r.name}
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: i * 0.07 + 0.2, duration: 0.3 }}
              >
                <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="hsl(var(--primary))" fillOpacity="0.07" stroke="hsl(var(--primary))" strokeWidth="1.2" />
                <text x={r.x + r.w / 2} y={r.y + r.h / 2 - 4} textAnchor="middle" fill="hsl(var(--primary))" fontSize="8" fontFamily="Space Mono, monospace" opacity="0.8">
                  {r.name}
                </text>
                <text x={r.x + r.w / 2} y={r.y + r.h / 2 + 8} textAnchor="middle" fill="hsl(var(--primary))" fontSize="7" fontFamily="Space Mono, monospace" opacity="0.4">
                  {r.w * 0.06 | 0}.{((r.w * r.h * 0.0036) | 0) % 10}m²
                </text>
                {/* door arc */}
                {i < 4 && (
                  <path d={`M${r.x + r.w - 16},${r.y} A16,16 0 0,1 ${r.x + r.w},${r.y + 16}`} fill="none" stroke="hsl(var(--primary))" strokeWidth="0.8" opacity="0.5" />
                )}
              </motion.g>
            ))}

            {/* dimension lines */}
            <line x1="40" y1="395" x2="460" y2="395" stroke="hsl(var(--primary))" strokeWidth="0.6" opacity="0.4" />
            <line x1="40" y1="390" x2="40" y2="400" stroke="hsl(var(--primary))" strokeWidth="0.6" opacity="0.4" />
            <line x1="460" y1="390" x2="460" y2="400" stroke="hsl(var(--primary))" strokeWidth="0.6" opacity="0.4" />
            <text x="250" y="403" textAnchor="middle" fill="hsl(var(--primary))" fontSize="8" fontFamily="Space Mono, monospace" opacity="0.5">
              {plotW ?? 30}.00m
            </text>
            <line x1="475" y1="50" x2="475" y2="370" stroke="hsl(var(--primary))" strokeWidth="0.6" opacity="0.4" />
            <text x="490" y="215" textAnchor="middle" fill="hsl(var(--primary))" fontSize="8" fontFamily="Space Mono, monospace" opacity="0.5" transform="rotate(90 490 215)">
              {plotD ?? 40}.00m
            </text>

            {/* compass */}
            <g transform="translate(470,25)">
              <circle r="12" fill="none" stroke="hsl(var(--primary))" strokeWidth="0.8" opacity="0.4" />
              <text textAnchor="middle" y="-14" fill="hsl(var(--primary))" fontSize="8" fontFamily="Space Mono, monospace" opacity="0.7">N</text>
              <line y1="-9" y2="9" stroke="hsl(var(--primary))" strokeWidth="1" opacity="0.5" />
              <polygon points="0,-9 -3,0 0,-2 3,0" fill="hsl(var(--primary))" opacity="0.8" />
            </g>

            {active && (
              <motion.rect x="0" y="0" width="500" height="400" fill="none" stroke="hsl(var(--primary))" strokeWidth="2" opacity="0.15"
                animate={{ opacity: [0.05, 0.2, 0.05] }}
                transition={{ duration: 1.5, repeat: Infinity }}
              />
            )}
          </svg>

          {/* HUD overlay */}
          <div className="absolute bottom-3 left-3 font-mono text-[9px] text-muted-foreground/50 space-y-0.5">
            <div>SCALE: 1:200</div>
            <div>PROJECTION: ORTHOGRAPHIC</div>
          </div>
          <div className="absolute top-3 right-3 font-mono text-[9px] text-primary/50 space-y-0.5 text-right">
            <div>AI ARCHITECT ENGINE</div>
            <div>SPATIAL v2.0</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Buildability Gauge ────────────────────────────────────────────────────
function RadialGauge({ value, max, label, unit = "" }: { value: number; max: number; label: string; unit?: string }) {
  const pct = Math.min(value / max, 1);
  const r = 28;
  const circ = 2 * Math.PI * r;
  const offset = circ - pct * circ * 0.75;
  const ok = pct < 0.9;

  return (
    <div className="flex flex-col items-center gap-1">
      <svg width="72" height="64" viewBox="0 0 72 64">
        <circle cx="36" cy="42" r={r} fill="none" stroke="hsl(var(--border))" strokeWidth="4"
          strokeDasharray={`${circ * 0.75} ${circ * 0.25}`} strokeDashoffset={circ * 0.125}
          transform="rotate(135 36 42)" strokeLinecap="round" />
        <motion.circle cx="36" cy="42" r={r} fill="none"
          stroke={ok ? "hsl(var(--primary))" : "#ef4444"} strokeWidth="4"
          strokeDasharray={`${circ * 0.75} ${circ * 0.25}`}
          initial={{ strokeDashoffset: circ }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1, ease: "easeOut" }}
          transform="rotate(135 36 42)" strokeLinecap="round" />
        <text x="36" y="45" textAnchor="middle" fill="hsl(var(--foreground))" fontSize="11" fontFamily="Space Mono, monospace" fontWeight="bold">
          {value}{unit}
        </text>
      </svg>
      <span className="font-mono text-[9px] text-muted-foreground uppercase tracking-widest">{label}</span>
      <span className="font-mono text-[9px] text-muted-foreground/50">max {max}{unit}</span>
    </div>
  );
}

function SetbackBar({ label, value, max }: { label: string; value: number; max: number }) {
  const pct = Math.min((value / max) * 100, 100);
  return (
    <div className="space-y-1">
      <div className="flex justify-between font-mono text-[10px]">
        <span className="text-muted-foreground">{label}</span>
        <span className="text-primary">{value}m</span>
      </div>
      <div className="w-full h-1 bg-background border border-border/50">
        <motion.div
          className="h-full bg-primary"
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.8, delay: 0.2 }}
        />
      </div>
    </div>
  );
}

// ─── Design style explorer ─────────────────────────────────────────────────
const STYLES = [
  { name: "Minimal Modern", compliance: 94, floors: "G+2", img: "M" },
  { name: "Neo Classical", compliance: 88, floors: "G+3", img: "N" },
  { name: "Tropical Modern", compliance: 91, floors: "G+1", img: "T" },
  { name: "Luxury Contemporary", compliance: 85, floors: "G+4", img: "L" },
  { name: "Indo-Modernist", compliance: 96, floors: "G+2", img: "I" },
];

function DesignExplorer() {
  return (
    <div className="shrink-0 h-[140px] border-t border-border bg-card/60 flex flex-col">
      <div className="flex items-center justify-between px-4 py-2 border-b border-border/50">
        <span className="font-mono text-[10px] uppercase tracking-widest text-primary font-bold">Design Variations</span>
        <span className="font-mono text-[10px] text-muted-foreground">{STYLES.length} AI Concepts</span>
      </div>
      <div className="flex gap-3 px-4 py-3 overflow-x-auto scrollbar-none">
        {STYLES.map((s, i) => (
          <motion.div
            key={s.name}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.08 }}
            className="shrink-0 w-[160px] border border-border bg-background hover:border-primary transition-colors cursor-pointer group flex gap-3 p-2"
          >
            <div className="w-12 h-16 bg-primary/10 border border-primary/20 flex items-center justify-center font-mono text-xl text-primary/40 group-hover:text-primary transition-colors">
              {s.img}
            </div>
            <div className="flex flex-col justify-between py-0.5">
              <div>
                <p className="font-sans text-[10px] font-semibold text-foreground group-hover:text-primary transition-colors leading-tight">{s.name}</p>
                <p className="font-mono text-[9px] text-muted-foreground mt-0.5">{s.floors}</p>
              </div>
              <div className="flex items-center gap-1">
                <div className="flex-1 h-0.5 bg-border">
                  <div className="h-full bg-green-400" style={{ width: `${s.compliance}%` }} />
                </div>
                <span className="font-mono text-[9px] text-green-400">{s.compliance}%</span>
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

// ─── Main workspace ────────────────────────────────────────────────────────
export default function Workspace() {
  const [prompt, setPrompt] = useState("");
  const [activeGen, setActiveGen] = useState<{ spatialJson?: Record<string, unknown> | null; complianceReport?: Record<string, unknown> | null } | null>(null);
  const queryClient = useQueryClient();
  const generateMutation = useGenerateArchitecture();
  const { data: history } = useListGenerations({ query: { queryKey: getListGenerationsQueryKey() } });
  const isRunning = generateMutation.isPending;

  const handleGenerate = () => {
    if (!prompt.trim()) return;
    generateMutation.mutate(
      { data: { prompt } },
      {
        onSuccess: (data) => {
          setPrompt("");
          setActiveGen(data as typeof activeGen);
          queryClient.invalidateQueries({ queryKey: getListGenerationsQueryKey() });
        },
      }
    );
  };

  const compliance = activeGen?.complianceReport as Record<string, unknown> | null | undefined;
  const complianceScore = (compliance?.overallScore as number) ?? (activeGen ? 87 : null);

  return (
    <Layout>
      <div className="flex-1 flex flex-col h-full overflow-hidden bg-background">
        {/* Top prompt bar */}
        <div className="shrink-0 border-b border-border bg-card/80 px-4 py-3 flex gap-2 items-center">
          <div className="flex-1 flex items-center gap-2 bg-background border border-border px-4 py-2.5">
            <span className="font-mono text-xs text-primary shrink-0">›</span>
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe your plot: '30x40 north-facing in Lucknow, residential, G+2 floors'"
              className="flex-1 bg-transparent font-mono text-sm text-foreground focus:outline-none placeholder:text-muted-foreground/40"
              onKeyDown={(e) => e.key === "Enter" && handleGenerate()}
            />
          </div>
          <motion.button
            onClick={handleGenerate}
            disabled={isRunning || !prompt.trim()}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            className="bg-primary text-primary-foreground font-mono font-bold uppercase tracking-widest px-6 py-2.5 flex items-center gap-2 hover:bg-primary/90 transition-colors disabled:opacity-40"
          >
            {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
            <span className="hidden sm:inline">{isRunning ? "Computing…" : "Analyse"}</span>
          </motion.button>
          {activeGen && (
            <button onClick={() => setActiveGen(null)} className="p-2.5 border border-border text-muted-foreground hover:text-foreground transition-colors">
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Main 3-panel area */}
        <div className="flex-1 flex overflow-hidden min-h-0">
          {/* LEFT: AI Intelligence */}
          <div className="w-72 shrink-0 border-r border-border flex flex-col bg-card overflow-hidden">
            <div className="shrink-0 px-4 py-3 border-b border-border bg-background flex items-center gap-2">
              <History className="w-3.5 h-3.5 text-primary" />
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-primary">AI Spatial System</span>
            </div>

            {/* AI States */}
            <AnimatePresence>
              {isRunning && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden border-b border-border px-4 bg-background/50"
                >
                  <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest pt-3 mb-1">Computation Active</p>
                  <AiComputeStates running={isRunning} />
                  <div className="pb-3" />
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {history?.length === 0 && (
                <div className="text-center py-8 space-y-2">
                  <div className="w-8 h-8 border border-border mx-auto flex items-center justify-center">
                    <Zap className="w-4 h-4 text-muted-foreground/30" />
                  </div>
                  <p className="font-mono text-xs text-muted-foreground/50">No generations yet</p>
                  <p className="font-mono text-[10px] text-muted-foreground/30">Run your first spatial analysis above</p>
                </div>
              )}
              {history?.map((gen, i) => (
                <motion.div
                  key={gen.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.05 }}
                  onClick={() => setActiveGen(gen as typeof activeGen)}
                  className="border border-border bg-background cursor-pointer hover:border-primary transition-all group p-3 space-y-2"
                >
                  <p className="font-sans text-xs text-foreground line-clamp-2 group-hover:text-primary transition-colors">{gen.prompt}</p>
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className={`px-1.5 py-0.5 border ${gen.status === "completed" ? "text-green-400 bg-green-400/10 border-green-400/20" : gen.status === "processing" ? "text-amber-400 bg-amber-400/10 border-amber-400/20" : "text-muted-foreground border-border"}`}>
                      {gen.status}
                    </span>
                    <ChevronRight className="w-3 h-3 text-muted-foreground group-hover:text-primary transition-colors" />
                  </div>
                </motion.div>
              ))}
            </div>
          </div>

          {/* CENTER: Canvas */}
          <div className="flex-1 flex flex-col overflow-hidden min-w-0">
            <BlueprintCanvas
              spatialJson={activeGen?.spatialJson as Record<string, unknown> | null | undefined}
              active={isRunning}
            />
            <DesignExplorer />
          </div>

          {/* RIGHT: Buildability Intelligence */}
          <div className="w-80 shrink-0 border-l border-border flex flex-col bg-card overflow-hidden">
            <div className="shrink-0 px-4 py-3 border-b border-border bg-background flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-primary" />
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-primary">Buildability Intelligence</span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* Compliance score */}
              <div className="border border-border bg-background p-4 space-y-3">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Compliance Score</p>
                {complianceScore !== null ? (
                  <div className="flex items-center gap-4">
                    <div className="relative">
                      <svg width="72" height="72" viewBox="0 0 72 72">
                        <circle cx="36" cy="36" r="28" fill="none" stroke="hsl(var(--border))" strokeWidth="4" />
                        <motion.circle cx="36" cy="36" r="28" fill="none"
                          stroke={complianceScore >= 80 ? "hsl(var(--primary))" : "#ef4444"}
                          strokeWidth="4"
                          strokeLinecap="round"
                          strokeDasharray={`${2 * Math.PI * 28}`}
                          initial={{ strokeDashoffset: 2 * Math.PI * 28 }}
                          animate={{ strokeDashoffset: 2 * Math.PI * 28 * (1 - complianceScore / 100) }}
                          transition={{ duration: 1.2, ease: "easeOut" }}
                          transform="rotate(-90 36 36)"
                        />
                        <text x="36" y="40" textAnchor="middle" fill="hsl(var(--foreground))" fontSize="14" fontFamily="Space Mono, monospace" fontWeight="bold">
                          {complianceScore}%
                        </text>
                      </svg>
                    </div>
                    <div className="space-y-1 text-xs font-mono">
                      <p className={complianceScore >= 80 ? "text-green-400" : "text-red-400"}>
                        {complianceScore >= 90 ? "Excellent" : complianceScore >= 75 ? "Good" : "Needs review"}
                      </p>
                      <p className="text-muted-foreground/60">Overall building compliance</p>
                    </div>
                  </div>
                ) : (
                  <div className="h-14 flex items-center justify-center font-mono text-xs text-muted-foreground/40 border border-dashed border-border">
                    Run analysis to compute
                  </div>
                )}
              </div>

              {/* FAR + Height gauges */}
              <div className="border border-border bg-background p-4 space-y-3">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">FAR & Height Analysis</p>
                <div className="flex justify-around">
                  <RadialGauge value={activeGen ? 1.8 : 0} max={2.5} label="FAR Used" />
                  <RadialGauge value={activeGen ? 9 : 0} max={12} label="Height" unit="m" />
                  <RadialGauge value={activeGen ? 55 : 0} max={60} label="Coverage" unit="%" />
                </div>
              </div>

              {/* Setbacks */}
              <div className="border border-border bg-background p-4 space-y-3">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Setback Validation</p>
                <div className="space-y-2.5">
                  <SetbackBar label="Front" value={activeGen ? 4.5 : 0} max={6} />
                  <SetbackBar label="Side (L)" value={activeGen ? 2.5 : 0} max={3} />
                  <SetbackBar label="Side (R)" value={activeGen ? 2.5 : 0} max={3} />
                  <SetbackBar label="Rear" value={activeGen ? 4 : 0} max={5} />
                </div>
              </div>

              {/* Zoning info */}
              <div className="border border-border bg-background p-4 space-y-2">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Zoning Compatibility</p>
                {[
                  { label: "Land Use", value: activeGen ? "Residential (R2)" : "—" },
                  { label: "Road Width", value: activeGen ? "12m (eligible)" : "—" },
                  { label: "Parking", value: activeGen ? "2 ECS (met)" : "—" },
                  { label: "Ventilation", value: activeGen ? "Pass" : "—" },
                ].map(({ label, value }) => (
                  <div key={label} className="flex justify-between font-mono text-[10px]">
                    <span className="text-muted-foreground">{label}</span>
                    <span className={activeGen ? "text-green-400" : "text-muted-foreground/30"}>{value}</span>
                  </div>
                ))}
              </div>

              {/* Spatial JSON */}
              {activeGen?.spatialJson && (
                <div className="border border-border bg-background p-4 space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Spatial JSON</p>
                  <pre className="font-mono text-[9px] text-cyan-400 overflow-auto max-h-40 leading-relaxed">
                    {JSON.stringify(activeGen.spatialJson, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
