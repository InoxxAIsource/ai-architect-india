import { useAuth } from "@workspace/replit-auth-web";
import { motion } from "framer-motion";
import { useEffect, useRef } from "react";
import { Zap, Layers, Shield, ArrowRight } from "lucide-react";
import { Link } from "wouter";

function AnimatedGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      canvas.width = canvas.offsetWidth;
      canvas.height = canvas.offsetHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    let frame = 0;
    let raf: number;

    const lines = Array.from({ length: 8 }, (_, i) => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      dx: (Math.random() - 0.5) * 0.3,
      dy: (Math.random() - 0.5) * 0.3,
      len: 40 + Math.random() * 120,
      angle: Math.random() * Math.PI * 2,
    }));

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      frame++;

      const amber = "rgba(245, 158, 11,";

      ctx.strokeStyle = `${amber} 0.06)`;
      ctx.lineWidth = 1;
      const gs = 40;
      for (let x = 0; x < canvas.width + gs; x += gs) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
      }
      for (let y = 0; y < canvas.height + gs; y += gs) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
      }

      ctx.strokeStyle = `${amber} 0.03)`;
      ctx.lineWidth = 0.5;
      const sg = 8;
      for (let x = 0; x < canvas.width + sg; x += sg) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
      }
      for (let y = 0; y < canvas.height + sg; y += sg) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
      }

      lines.forEach((l) => {
        l.x += l.dx;
        l.y += l.dy;
        l.angle += 0.002;
        if (l.x < -200) l.x = canvas.width + 200;
        if (l.x > canvas.width + 200) l.x = -200;
        if (l.y < -200) l.y = canvas.height + 200;
        if (l.y > canvas.height + 200) l.y = -200;

        const pulse = 0.4 + 0.3 * Math.sin(frame * 0.02 + l.x);
        ctx.strokeStyle = `${amber} ${pulse})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(l.x, l.y);
        ctx.lineTo(
          l.x + Math.cos(l.angle) * l.len,
          l.y + Math.sin(l.angle) * l.len
        );
        ctx.stroke();

        ctx.fillStyle = `${amber} ${pulse})`;
        ctx.beginPath();
        ctx.arc(l.x, l.y, 1.5, 0, Math.PI * 2);
        ctx.fill();
      });

      const rooms = [
        { x: 80, y: 120, w: 180, h: 120, label: "Living Room" },
        { x: 280, y: 120, w: 120, h: 120, label: "Master Bed" },
        { x: 80, y: 260, w: 120, h: 100, label: "Kitchen" },
        { x: 220, y: 260, w: 80, h: 100, label: "Bath" },
        { x: 320, y: 260, w: 80, h: 100, label: "Bed 2" },
      ];

      rooms.forEach((r) => {
        const opacity = 0.08 + 0.04 * Math.sin(frame * 0.015);
        ctx.strokeStyle = `${amber} ${opacity * 4})`;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.fillStyle = `${amber} ${opacity})`;
        ctx.fillRect(r.x, r.y, r.w, r.h);

        ctx.fillStyle = `${amber} 0.25)`;
        ctx.font = "9px 'Space Mono', monospace";
        ctx.fillText(r.label, r.x + 8, r.y + 16);

        ctx.strokeStyle = `${amber} 0.15)`;
        ctx.lineWidth = 0.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(r.x + r.w / 2, r.y);
        ctx.lineTo(r.x + r.w / 2, r.y + r.h);
        ctx.stroke();
        ctx.setLineDash([]);
      });

      ctx.fillStyle = `${amber} 0.5)`;
      ctx.font = "9px 'Space Mono', monospace";
      ctx.fillText(`LAT: 28.6139  LNG: 77.2090`, 40, canvas.height - 60);
      ctx.fillText(`PLOT: 30.0m × 40.0m`, 40, canvas.height - 45);
      ctx.fillText(`FAR: 2.1 / 2.5  COMPLIANCE: 87%`, 40, canvas.height - 30);

      raf = requestAnimationFrame(draw);
    };

    draw();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />;
}

const features = [
  { icon: Layers, text: "Spatial FAR Analysis" },
  { icon: Shield, text: "Bylaw Compliance Engine" },
  { icon: Zap, text: "AI Generation System" },
];

export default function Login() {
  const { login, isLoading, isAuthenticated } = useAuth();

  if (isAuthenticated) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center space-y-4">
          <p className="font-mono text-sm text-muted-foreground">Already signed in.</p>
          <Link href="/workspace" className="font-mono text-sm text-primary hover:underline">
            Go to Workspace →
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex overflow-hidden">
      {/* LEFT: Cinematic blueprint visual */}
      <div className="hidden lg:flex flex-1 relative flex-col justify-between p-12 overflow-hidden">
        <AnimatedGrid />
        <div className="relative z-10">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-8 h-8 bg-primary flex items-center justify-center font-mono font-bold text-primary-foreground text-lg">A</div>
            <span className="font-mono font-bold tracking-tight text-lg text-primary">AI ARCHITECT INDIA</span>
          </Link>
        </div>
        <div className="relative z-10 space-y-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1 }}
          >
            <p className="font-mono text-xs text-primary uppercase tracking-widest mb-4">Computational Architecture OS</p>
            <h2 className="font-sans text-4xl font-bold text-foreground leading-tight">
              The future of<br />
              <span className="text-primary">architectural intelligence.</span>
            </h2>
            <p className="mt-4 font-sans text-muted-foreground max-w-sm">
              Describe any plot in natural language. Receive FAR calculations, compliance analysis, and spatial plans — instantly.
            </p>
          </motion.div>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4, duration: 0.8 }}
            className="space-y-3"
          >
            {features.map(({ icon: Icon, text }, i) => (
              <motion.div
                key={text}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.6 + i * 0.15 }}
                className="flex items-center gap-3"
              >
                <div className="w-8 h-8 border border-primary/40 bg-primary/10 flex items-center justify-center">
                  <Icon className="w-4 h-4 text-primary" />
                </div>
                <span className="font-mono text-sm text-muted-foreground">{text}</span>
              </motion.div>
            ))}
          </motion.div>
          <div className="font-mono text-xs text-muted-foreground/40 space-y-1">
            <p>COORD: 28.6139°N  77.2090°E</p>
            <p>SYSTEM: AI ARCHITECT ENGINE v2.0</p>
          </div>
        </div>
      </div>

      {/* RIGHT: Auth panel */}
      <div className="w-full lg:w-[480px] flex flex-col items-center justify-center px-8 py-16 bg-background border-l border-border relative">
        <div
          className="absolute inset-0 opacity-[0.03] pointer-events-none"
          style={{
            backgroundImage: "linear-gradient(to right, hsl(var(--primary)) 1px, transparent 1px), linear-gradient(to bottom, hsl(var(--primary)) 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        />
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8 }}
          className="relative z-10 w-full max-w-sm space-y-10"
        >
          <div className="space-y-2">
            <div className="flex items-center gap-2 lg:hidden mb-6">
              <div className="w-7 h-7 bg-primary flex items-center justify-center font-mono font-bold text-primary-foreground">A</div>
              <span className="font-mono font-bold text-primary">AI ARCHITECT INDIA</span>
            </div>
            <h1 className="font-sans text-3xl font-bold text-foreground">Access the Platform</h1>
            <p className="font-sans text-muted-foreground">
              Sign in to your computational workspace and start analyzing buildings across India.
            </p>
          </div>

          <div className="space-y-4">
            <motion.button
              onClick={login}
              disabled={isLoading}
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.99 }}
              className="w-full flex items-center justify-center gap-3 bg-primary text-primary-foreground font-mono font-bold uppercase tracking-widest px-8 py-4 hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {isLoading ? (
                <span className="animate-pulse">Connecting…</span>
              ) : (
                <>Sign In <ArrowRight className="w-4 h-4" /></>
              )}
            </motion.button>
            <p className="font-mono text-xs text-muted-foreground text-center">
              Secure single sign-on. No separate account required.
            </p>
          </div>

          <div className="space-y-4 border-t border-border pt-6">
            <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Platform capabilities</p>
            <div className="grid grid-cols-2 gap-3">
              {["FAR Calculator", "Setback Engine", "AI Spatial", "10 Cities"].map((cap) => (
                <div key={cap} className="border border-border bg-card px-3 py-2 font-mono text-xs text-muted-foreground">
                  {cap}
                </div>
              ))}
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
