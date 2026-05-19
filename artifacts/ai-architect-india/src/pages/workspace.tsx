import { Layout } from "@/components/layout";
import { useState, useEffect } from "react";
import { useGenerateArchitecture, useListGenerations, getListGenerationsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Loader2, Zap, History, Layers, ChevronRight, RotateCcw, AlertTriangle } from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Room {
  type: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  floor: number;
  area: number;
}

interface SpatialJson {
  plot: { width: number; depth: number; area: number; facing: string; city: string };
  rooms: Room[];
  setbacks: { front: number; rear: number; side_left: number; side_right: number };
  floors: number;
  building_type: string;
  total_built_area: number;
}

interface ComplianceCheck {
  rule: string;
  status: "pass" | "fail" | "warn";
  value: number | string;
  limit: number | string;
}

interface ComplianceReport {
  overall_score: number;
  far_utilized: number;
  far_limit: number;
  ground_coverage: number;
  ground_coverage_limit: number;
  setback_front: number;
  setback_rear: number;
  setback_side: number;
  setback_front_required: number;
  setback_rear_required: number;
  setback_side_required: number;
  max_height: number;
  height_limit: number;
  parking_required: boolean;
  parking_provided: number;
  checks: ComplianceCheck[];
  buildability_index: number;
  city: string;
  zoning: string;
  recommendations: string[];
}

// ─── AI State machine ─────────────────────────────────────────────────────────

const AI_STATES = [
  { id: "parsing",    label: "Parsing site geometry",    color: "text-cyan-400" },
  { id: "bylaws",     label: "Reading city bylaws",       color: "text-amber-400" },
  { id: "far",        label: "Evaluating FAR limits",     color: "text-amber-400" },
  { id: "setback",    label: "Calculating setbacks",      color: "text-green-400" },
  { id: "rooms",      label: "Placing room adjacency",    color: "text-cyan-400" },
  { id: "geometry",   label: "Generating geometry",       color: "text-green-400" },
  { id: "compliance", label: "Validating compliance",     color: "text-green-400" },
  { id: "complete",   label: "Analysis complete",         color: "text-green-400" },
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
    }, 800);
    return () => clearInterval(interval);
  }, [running]);

  if (!running && step === 0) return null;

  return (
    <div className="space-y-1.5 py-2">
      {AI_STATES.slice(0, Math.max(step + 1, 1)).map((st, i) => (
        <motion.div key={st.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.25 }}
          className="flex items-center gap-2 font-mono text-xs">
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

// ─── Blueprint SVG Canvas ─────────────────────────────────────────────────────

function BlueprintCanvas({ spatialJson, active, error }: {
  spatialJson?: SpatialJson | null;
  active: boolean;
  error?: string | null;
}) {
  if (error) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4 bg-background/50 border border-dashed border-red-500/30">
        <AlertTriangle className="w-8 h-8 text-red-400/60" />
        <div className="text-center space-y-1">
          <p className="font-mono text-xs text-red-400">Generation failed</p>
          <p className="font-mono text-[10px] text-muted-foreground/50 max-w-xs text-center">{error}</p>
        </div>
      </div>
    );
  }

  if (!spatialJson || !spatialJson.rooms?.length) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4 bg-background/50">
        <svg viewBox="0 0 200 160" className="w-48 h-36 opacity-10">
          <defs>
            <pattern id="empty-grid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="hsl(var(--primary))" strokeWidth="0.4" />
            </pattern>
          </defs>
          <rect width="200" height="160" fill="url(#empty-grid)" />
          <rect x="20" y="20" width="160" height="120" fill="none" stroke="hsl(var(--primary))" strokeWidth="1" strokeDasharray="6 3" />
        </svg>
        <div className="text-center space-y-1">
          <p className="font-mono text-xs text-muted-foreground/50">Drafting table ready</p>
          <p className="font-mono text-[10px] text-muted-foreground/30">Describe a plot above to generate spatial layout</p>
        </div>
      </div>
    );
  }

  const { plot, rooms, setbacks } = spatialJson;
  const floor1Rooms = rooms.filter((r) => r.floor === 1);

  // Map plot metres to SVG units — scale to fit in 500×400 viewBox with padding
  const PAD = 30;
  const SVG_W = 500;
  const SVG_H = 400;
  const scaleX = (SVG_W - PAD * 2) / plot.width;
  const scaleY = (SVG_H - PAD * 2) / plot.depth;

  const mx = (v: number) => PAD + v * scaleX;
  const my = (v: number) => PAD + v * scaleY;
  const sw = (v: number) => v * scaleX;
  const sh = (v: number) => v * scaleY;

  return (
    <div className="relative w-full h-full flex flex-col overflow-hidden">
      {/* ruler top */}
      <div className="flex shrink-0 h-6 border-b border-border bg-card/80">
        <div className="w-6 shrink-0 border-r border-border bg-card" />
        <div className="flex-1 relative overflow-hidden">
          {Array.from({ length: Math.ceil(plot.width / 5) + 1 }, (_, i) => i * 5).map((n) => (
            <span key={n} className="absolute font-mono text-[9px] text-muted-foreground/50 top-1" style={{ left: `${(n / plot.width) * 100}%` }}>{n}m</span>
          ))}
        </div>
      </div>
      <div className="flex flex-1 overflow-hidden">
        {/* ruler left */}
        <div className="w-6 shrink-0 border-r border-border bg-card/80 relative overflow-hidden">
          {Array.from({ length: Math.ceil(plot.depth / 5) + 1 }, (_, i) => i * 5).map((n) => (
            <span key={n} className="absolute font-mono text-[8px] text-muted-foreground/50 left-0.5 origin-left rotate-90" style={{ top: `${(n / plot.depth) * 100}%` }}>{n}</span>
          ))}
        </div>

        {/* main SVG */}
        <div className="flex-1 relative overflow-hidden bg-background/50">
          <svg viewBox={`0 0 ${SVG_W} ${SVG_H}`} className="absolute inset-0 w-full h-full">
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

            <rect width={SVG_W} height={SVG_H} fill="url(#grid-minor)" />
            <rect width={SVG_W} height={SVG_H} fill="url(#grid-major)" />

            {/* plot boundary */}
            <motion.rect x={PAD} y={PAD} width={sw(plot.width)} height={sh(plot.depth)}
              fill="none" stroke="hsl(var(--primary))" strokeWidth="1.5"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}
              filter="url(#glow)" />
            <text x={PAD + 2} y={PAD - 4} fill="hsl(var(--primary))" fontSize="8" fontFamily="Space Mono, monospace" opacity="0.7">
              PLOT — {plot.width}m × {plot.depth}m · {plot.city.toUpperCase()} · {plot.facing.toUpperCase()}-FACING
            </text>

            {/* setback boundary */}
            <rect
              x={mx(setbacks.side_left)} y={my(setbacks.front)}
              width={sw(plot.width - setbacks.side_left - setbacks.side_right)}
              height={sh(plot.depth - setbacks.front - setbacks.rear)}
              fill="none" stroke="hsl(var(--primary))" strokeWidth="0.5" strokeDasharray="4 4" opacity="0.35"
            />
            <text x={mx(setbacks.side_left) + 2} y={my(setbacks.front) + 10} fill="hsl(var(--primary))" fontSize="7" fontFamily="Space Mono, monospace" opacity="0.4">
              SETBACK ZONE
            </text>

            {/* rooms — floor 1 */}
            {floor1Rooms.map((r, i) => (
              <motion.g key={`${r.type}-${i}`}
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: i * 0.08 + 0.3, duration: 0.3 }}>
                <rect x={mx(r.x)} y={my(r.y)} width={sw(r.width)} height={sh(r.height)}
                  fill="hsl(var(--primary))" fillOpacity="0.07" stroke="hsl(var(--primary))" strokeWidth="1.2" />
                <text x={mx(r.x) + sw(r.width) / 2} y={my(r.y) + sh(r.height) / 2 - 4}
                  textAnchor="middle" fill="hsl(var(--primary))" fontSize="8" fontFamily="Space Mono, monospace" opacity="0.85">
                  {r.name}
                </text>
                <text x={mx(r.x) + sw(r.width) / 2} y={my(r.y) + sh(r.height) / 2 + 8}
                  textAnchor="middle" fill="hsl(var(--primary))" fontSize="7" fontFamily="Space Mono, monospace" opacity="0.45">
                  {r.area}m²
                </text>
                {/* door arc */}
                {i < 5 && sw(r.width) > 20 && (
                  <path d={`M${mx(r.x) + sw(r.width) - 12},${my(r.y)} A12,12 0 0,1 ${mx(r.x) + sw(r.width)},${my(r.y) + 12}`}
                    fill="none" stroke="hsl(var(--primary))" strokeWidth="0.8" opacity="0.4" />
                )}
              </motion.g>
            ))}

            {/* dimension lines */}
            <line x1={PAD} y1={SVG_H - 8} x2={PAD + sw(plot.width)} y2={SVG_H - 8} stroke="hsl(var(--primary))" strokeWidth="0.6" opacity="0.4" />
            <line x1={PAD} y1={SVG_H - 12} x2={PAD} y2={SVG_H - 4} stroke="hsl(var(--primary))" strokeWidth="0.6" opacity="0.4" />
            <line x1={PAD + sw(plot.width)} y1={SVG_H - 12} x2={PAD + sw(plot.width)} y2={SVG_H - 4} stroke="hsl(var(--primary))" strokeWidth="0.6" opacity="0.4" />
            <text x={PAD + sw(plot.width) / 2} y={SVG_H - 2} textAnchor="middle" fill="hsl(var(--primary))" fontSize="8" fontFamily="Space Mono, monospace" opacity="0.5">
              {plot.width}.00m
            </text>
            <line x1={SVG_W - 8} y1={PAD} x2={SVG_W - 8} y2={PAD + sh(plot.depth)} stroke="hsl(var(--primary))" strokeWidth="0.6" opacity="0.4" />
            <text x={SVG_W - 2} y={PAD + sh(plot.depth) / 2} textAnchor="middle" fill="hsl(var(--primary))" fontSize="8" fontFamily="Space Mono, monospace" opacity="0.5" transform={`rotate(90 ${SVG_W - 2} ${PAD + sh(plot.depth) / 2})`}>
              {plot.depth}.00m
            </text>

            {/* compass */}
            <g transform="translate(470,20)">
              <circle r="12" fill="none" stroke="hsl(var(--primary))" strokeWidth="0.8" opacity="0.4" />
              <text textAnchor="middle" y="-14" fill="hsl(var(--primary))" fontSize="8" fontFamily="Space Mono, monospace" opacity="0.7">N</text>
              <line y1="-9" y2="9" stroke="hsl(var(--primary))" strokeWidth="1" opacity="0.5" />
              <polygon points="0,-9 -3,0 0,-2 3,0" fill="hsl(var(--primary))" opacity="0.8" />
            </g>

            {active && (
              <motion.rect x="0" y="0" width={SVG_W} height={SVG_H} fill="none" stroke="hsl(var(--primary))" strokeWidth="2" opacity="0.15"
                animate={{ opacity: [0.05, 0.2, 0.05] }} transition={{ duration: 1.5, repeat: Infinity }} />
            )}
          </svg>

          <div className="absolute bottom-3 left-3 font-mono text-[9px] text-muted-foreground/50 space-y-0.5">
            <div>SCALE: 1:{Math.round(plot.width * 10)}</div>
            <div>PROJECTION: ORTHOGRAPHIC</div>
            {spatialJson.floors > 1 && <div className="text-amber-400/60">FLOOR 1 OF {spatialJson.floors} SHOWN</div>}
          </div>
          <div className="absolute top-3 right-3 font-mono text-[9px] text-primary/50 space-y-0.5 text-right">
            <div>AI ARCHITECT ENGINE</div>
            <div>SPATIAL v3.0</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Radial gauge ─────────────────────────────────────────────────────────────

function RadialGauge({ value, max, label, unit = "", decimals = 0 }: { value: number; max: number; label: string; unit?: string; decimals?: number }) {
  const pct = Math.min(value / max, 1);
  const r = 28;
  const circ = 2 * Math.PI * r;
  const offset = circ - pct * circ * 0.75;
  const ok = pct < 0.9;
  const display = decimals > 0 ? value.toFixed(decimals) : Math.round(value);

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
          {display}{unit}
        </text>
      </svg>
      <span className="font-mono text-[9px] text-muted-foreground uppercase tracking-widest">{label}</span>
      <span className="font-mono text-[9px] text-muted-foreground/50">max {max}{unit}</span>
    </div>
  );
}

function SetbackBar({ label, value, required }: { label: string; value: number; required: number }) {
  const pass = value >= required;
  const pct = Math.min((value / (required * 2)) * 100, 100);
  return (
    <div className="space-y-1">
      <div className="flex justify-between font-mono text-[10px]">
        <span className="text-muted-foreground">{label}</span>
        <span className={pass ? "text-green-400" : "text-red-400"}>{value}m <span className="text-muted-foreground/40">(min {required}m)</span></span>
      </div>
      <div className="w-full h-1 bg-background border border-border/50">
        <motion.div className={`h-full ${pass ? "bg-primary" : "bg-red-500"}`}
          initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8, delay: 0.2 }} />
      </div>
    </div>
  );
}

// ─── Compliance check row ─────────────────────────────────────────────────────

function CheckRow({ check }: { check: ComplianceCheck }) {
  const color = check.status === "pass" ? "text-green-400" : check.status === "warn" ? "text-amber-400" : "text-red-400";
  const icon = check.status === "pass" ? "✓" : check.status === "warn" ? "⚠" : "✗";
  return (
    <div className="flex items-center justify-between font-mono text-[10px]">
      <span className={`${color} mr-1.5`}>{icon}</span>
      <span className="text-muted-foreground flex-1">{check.rule}</span>
      <span className={color}>{String(check.value)}</span>
    </div>
  );
}

// ─── Main workspace ───────────────────────────────────────────────────────────

export default function Workspace() {
  const [prompt, setPrompt] = useState("");
  const [activeGen, setActiveGen] = useState<{
    spatialJson?: Record<string, unknown> | null;
    complianceReport?: Record<string, unknown> | null;
    prompt?: string;
    city?: string | null;
  } | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const generateMutation = useGenerateArchitecture();
  const { data: history } = useListGenerations({ query: { queryKey: getListGenerationsQueryKey() } });
  const isRunning = generateMutation.isPending;

  const handleGenerate = () => {
    if (!prompt.trim()) return;
    setGenError(null);
    generateMutation.mutate(
      { data: { prompt } },
      {
        onSuccess: (data) => {
          setPrompt("");
          setActiveGen(data as typeof activeGen);
          queryClient.invalidateQueries({ queryKey: getListGenerationsQueryKey() });
        },
        onError: (err) => {
          setGenError(err instanceof Error ? err.message : "Generation failed — try again");
        },
      }
    );
  };

  const spatial = activeGen?.spatialJson as SpatialJson | null | undefined;
  const compliance = activeGen?.complianceReport as ComplianceReport | null | undefined;

  return (
    <Layout>
      <div className="flex-1 flex flex-col h-full overflow-hidden bg-background">

        {/* Top prompt bar */}
        <div className="shrink-0 border-b border-border bg-card/80 px-4 py-3 flex gap-2 items-center">
          <div className="flex-1 flex items-center gap-2 bg-background border border-border px-4 py-2.5">
            <span className="font-mono text-xs text-primary shrink-0">›</span>
            <input type="text" value={prompt} onChange={(e) => setPrompt(e.target.value)}
              placeholder="E.g. '30x40 east-facing duplex in Lucknow, G+2' or 'Commercial G+4 Noida sector 62'"
              className="flex-1 bg-transparent font-mono text-sm text-foreground focus:outline-none placeholder:text-muted-foreground/40"
              onKeyDown={(e) => e.key === "Enter" && handleGenerate()} />
          </div>
          <motion.button onClick={handleGenerate} disabled={isRunning || !prompt.trim()}
            whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
            className="bg-primary text-primary-foreground font-mono font-bold uppercase tracking-widest px-6 py-2.5 flex items-center gap-2 hover:bg-primary/90 transition-colors disabled:opacity-40">
            {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
            <span className="hidden sm:inline">{isRunning ? "Computing…" : "Analyse"}</span>
          </motion.button>
          {(activeGen || genError) && (
            <button onClick={() => { setActiveGen(null); setGenError(null); }}
              className="p-2.5 border border-border text-muted-foreground hover:text-foreground transition-colors">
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

            <AnimatePresence>
              {isRunning && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden border-b border-border px-4 bg-background/50">
                  <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest pt-3 mb-1">Computation Active</p>
                  <AiComputeStates running={isRunning} />
                  <div className="pb-3" />
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {(!history || history.length === 0) && !isRunning && (
                <div className="text-center py-8 space-y-2">
                  <div className="w-8 h-8 border border-border mx-auto flex items-center justify-center">
                    <Zap className="w-4 h-4 text-muted-foreground/30" />
                  </div>
                  <p className="font-mono text-xs text-muted-foreground/50">No analyses yet</p>
                  <p className="font-mono text-[10px] text-muted-foreground/30">Describe a plot above to start</p>
                </div>
              )}
              {history?.map((gen, i) => (
                <motion.div key={gen.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
                  onClick={() => { setActiveGen(gen as typeof activeGen); setGenError(null); }}
                  className="border border-border bg-background cursor-pointer hover:border-primary transition-all group p-3 space-y-2">
                  <p className="font-sans text-xs text-foreground line-clamp-2 group-hover:text-primary transition-colors">{gen.prompt}</p>
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <div className="flex items-center gap-2">
                      <span className={`px-1.5 py-0.5 border ${gen.status === "completed" ? "text-green-400 bg-green-400/10 border-green-400/20" : "text-muted-foreground border-border"}`}>
                        {gen.status}
                      </span>
                      {gen.city && <span className="text-muted-foreground/60">{gen.city}</span>}
                    </div>
                    <ChevronRight className="w-3 h-3 text-muted-foreground group-hover:text-primary transition-colors" />
                  </div>
                </motion.div>
              ))}
            </div>
          </div>

          {/* CENTER: Blueprint canvas */}
          <div className="flex-1 flex flex-col overflow-hidden min-w-0">
            <BlueprintCanvas spatialJson={spatial} active={isRunning} error={genError} />
          </div>

          {/* RIGHT: Buildability Intelligence */}
          <div className="w-80 shrink-0 border-l border-border flex flex-col bg-card overflow-hidden">
            <div className="shrink-0 px-4 py-3 border-b border-border bg-background flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-primary" />
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-primary">Buildability Intelligence</span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">

              {/* Compliance score */}
              <div className="border border-border bg-background p-4 space-y-3">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Compliance Score</p>
                {compliance ? (
                  <div className="flex items-center gap-4">
                    <div className="relative">
                      <svg width="72" height="72" viewBox="0 0 72 72">
                        <circle cx="36" cy="36" r="28" fill="none" stroke="hsl(var(--border))" strokeWidth="4" />
                        <motion.circle cx="36" cy="36" r="28" fill="none"
                          stroke={compliance.overall_score >= 80 ? "hsl(var(--primary))" : compliance.overall_score >= 60 ? "#f59e0b" : "#ef4444"}
                          strokeWidth="4" strokeLinecap="round"
                          strokeDasharray={`${2 * Math.PI * 28}`}
                          initial={{ strokeDashoffset: 2 * Math.PI * 28 }}
                          animate={{ strokeDashoffset: 2 * Math.PI * 28 * (1 - compliance.overall_score / 100) }}
                          transition={{ duration: 1.2, ease: "easeOut" }}
                          transform="rotate(-90 36 36)" />
                        <text x="36" y="40" textAnchor="middle" fill="hsl(var(--foreground))" fontSize="14" fontFamily="Space Mono, monospace" fontWeight="bold">
                          {compliance.overall_score}%
                        </text>
                      </svg>
                    </div>
                    <div className="space-y-1 text-xs font-mono">
                      <p className={compliance.overall_score >= 80 ? "text-green-400" : compliance.overall_score >= 60 ? "text-amber-400" : "text-red-400"}>
                        {compliance.overall_score >= 90 ? "Excellent" : compliance.overall_score >= 75 ? "Good" : compliance.overall_score >= 60 ? "Marginal" : "Violations found"}
                      </p>
                      <p className="text-muted-foreground/60">{compliance.city}</p>
                      <p className="text-muted-foreground/40">{compliance.zoning}</p>
                    </div>
                  </div>
                ) : (
                  <div className="h-14 flex items-center justify-center font-mono text-xs text-muted-foreground/40 border border-dashed border-border">
                    Run analysis to compute
                  </div>
                )}
              </div>

              {/* FAR + metrics */}
              <div className="border border-border bg-background p-4 space-y-3">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">FAR & Coverage</p>
                <div className="flex justify-around">
                  <RadialGauge value={compliance?.far_utilized ?? 0} max={compliance?.far_limit ?? 2.5} label="FAR Used" decimals={2} />
                  <RadialGauge value={compliance?.max_height ?? 0} max={compliance?.height_limit ?? 15} label="Height" unit="m" />
                  <RadialGauge value={compliance?.ground_coverage ?? 0} max={compliance?.ground_coverage_limit ?? 60} label="Coverage" unit="%" />
                </div>
              </div>

              {/* Setbacks */}
              <div className="border border-border bg-background p-4 space-y-3">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Setback Validation</p>
                {compliance ? (
                  <div className="space-y-2.5">
                    <SetbackBar label="Front" value={compliance.setback_front} required={compliance.setback_front_required} />
                    <SetbackBar label="Side" value={compliance.setback_side} required={compliance.setback_side_required} />
                    <SetbackBar label="Rear" value={compliance.setback_rear} required={compliance.setback_rear_required} />
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {["Front", "Side", "Rear"].map((l) => (
                      <div key={l} className="space-y-1">
                        <div className="flex justify-between font-mono text-[10px]">
                          <span className="text-muted-foreground">{l}</span>
                          <span className="text-muted-foreground/30">—</span>
                        </div>
                        <div className="w-full h-1 bg-background border border-border/30" />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Compliance checks */}
              {compliance?.checks && compliance.checks.length > 0 && (
                <div className="border border-border bg-background p-4 space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Rule Checks</p>
                  <div className="space-y-2">
                    {compliance.checks.map((c, i) => <CheckRow key={i} check={c} />)}
                  </div>
                </div>
              )}

              {/* Recommendations */}
              {compliance?.recommendations && compliance.recommendations.length > 0 && (
                <div className="border border-border bg-background p-4 space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">AI Recommendations</p>
                  <div className="space-y-2">
                    {compliance.recommendations.map((r, i) => (
                      <p key={i} className="font-mono text-[10px] text-muted-foreground/70 leading-relaxed border-l border-primary/30 pl-2">{r}</p>
                    ))}
                  </div>
                </div>
              )}

              {/* Plot summary */}
              {spatial && (
                <div className="border border-border bg-background p-4 space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Plot Summary</p>
                  {[
                    { label: "Plot Area", value: `${spatial.plot.area}m²` },
                    { label: "Built Area", value: `${spatial.total_built_area}m²` },
                    { label: "Floors", value: `G+${spatial.floors - 1}` },
                    { label: "Building Type", value: spatial.building_type },
                    { label: "Facing", value: spatial.plot.facing },
                    { label: "Rooms (GF)", value: String(spatial.rooms.filter(r => r.floor === 1).length) },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex justify-between font-mono text-[10px]">
                      <span className="text-muted-foreground">{label}</span>
                      <span className="text-primary/80 capitalize">{value}</span>
                    </div>
                  ))}
                </div>
              )}

            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
