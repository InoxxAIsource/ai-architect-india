import { Layout } from "@/components/layout";
import { useState } from "react";
import { useListProjects, useCreateProject, getListProjectsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Plus, Loader2, FolderOpen, ArrowRight, X } from "lucide-react";

const BUILDING_TYPES = ["residential", "commercial", "mixed_use", "industrial"] as const;
const FACINGS = ["north", "south", "east", "west", "north_east", "north_west", "south_east", "south_west"] as const;

function statusColor(status: string) {
  switch (status) {
    case "completed": return "text-green-400 bg-green-400/10 border-green-400/30";
    case "analyzing": return "text-amber-400 bg-amber-400/10 border-amber-400/30";
    case "archived": return "text-slate-400 bg-slate-400/10 border-slate-400/30";
    default: return "text-blue-400 bg-blue-400/10 border-blue-400/30";
  }
}

export default function Projects() {
  const queryClient = useQueryClient();
  const { data: projects, isLoading } = useListProjects({ query: { queryKey: getListProjectsQueryKey() } });
  const createMutation = useCreateProject();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    name: "",
    description: "",
    city: "",
    plotWidth: "",
    plotDepth: "",
    buildingType: "residential" as typeof BUILDING_TYPES[number],
    floors: "",
    facing: "north" as typeof FACINGS[number],
  });

  const handleCreate = () => {
    if (!form.name || !form.city || !form.plotWidth || !form.plotDepth) return;
    createMutation.mutate(
      {
        data: {
          name: form.name,
          description: form.description || undefined,
          city: form.city,
          plotWidth: Number(form.plotWidth),
          plotDepth: Number(form.plotDepth),
          buildingType: form.buildingType,
          floors: form.floors ? Number(form.floors) : undefined,
          facing: form.facing,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
          setShowForm(false);
          setForm({ name: "", description: "", city: "", plotWidth: "", plotDepth: "", buildingType: "residential", floors: "", facing: "north" });
        },
      }
    );
  };

  return (
    <Layout>
      <div className="flex-1 overflow-y-auto p-8">
        <div className="max-w-6xl mx-auto space-y-8">
          {/* Header */}
          <div className="flex items-end justify-between">
            <div>
              <p className="font-mono text-xs text-primary uppercase tracking-widest mb-2">Architecture Projects</p>
              <h1 className="font-sans text-3xl font-bold text-foreground">Project Registry</h1>
            </div>
            <button
              onClick={() => setShowForm(true)}
              data-testid="button-create-project"
              className="flex items-center gap-2 bg-primary text-primary-foreground font-mono text-sm font-bold uppercase tracking-widest px-6 py-3 hover:bg-primary/90 transition-colors"
            >
              <Plus className="w-4 h-4" /> New Project
            </button>
          </div>

          {/* New Project Form */}
          {showForm && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="border border-primary/40 bg-card p-6 space-y-6"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-mono text-sm font-bold uppercase tracking-widest text-primary">New Project</h2>
                <button onClick={() => setShowForm(false)} className="text-muted-foreground hover:text-foreground transition-colors">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2 space-y-1">
                  <label className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Project Name *</label>
                  <input
                    data-testid="input-project-name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Kumar Residence Phase 2"
                    className="w-full bg-background border border-border px-4 py-3 font-mono text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-xs text-muted-foreground uppercase tracking-widest">City *</label>
                  <input
                    data-testid="input-project-city"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="Lucknow"
                    className="w-full bg-background border border-border px-4 py-3 font-mono text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Building Type *</label>
                  <select
                    data-testid="select-building-type"
                    value={form.buildingType}
                    onChange={(e) => setForm({ ...form, buildingType: e.target.value as typeof BUILDING_TYPES[number] })}
                    className="w-full bg-background border border-border px-4 py-3 font-mono text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
                  >
                    {BUILDING_TYPES.map((t) => <option key={t} value={t}>{t.replace("_", " ")}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Plot Width (m) *</label>
                  <input
                    data-testid="input-plot-width"
                    type="number"
                    value={form.plotWidth}
                    onChange={(e) => setForm({ ...form, plotWidth: e.target.value })}
                    placeholder="30"
                    className="w-full bg-background border border-border px-4 py-3 font-mono text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Plot Depth (m) *</label>
                  <input
                    data-testid="input-plot-depth"
                    type="number"
                    value={form.plotDepth}
                    onChange={(e) => setForm({ ...form, plotDepth: e.target.value })}
                    placeholder="40"
                    className="w-full bg-background border border-border px-4 py-3 font-mono text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Floors</label>
                  <input
                    data-testid="input-floors"
                    type="number"
                    value={form.floors}
                    onChange={(e) => setForm({ ...form, floors: e.target.value })}
                    placeholder="2"
                    className="w-full bg-background border border-border px-4 py-3 font-mono text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Facing</label>
                  <select
                    data-testid="select-facing"
                    value={form.facing}
                    onChange={(e) => setForm({ ...form, facing: e.target.value as typeof FACINGS[number] })}
                    className="w-full bg-background border border-border px-4 py-3 font-mono text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
                  >
                    {FACINGS.map((f) => <option key={f} value={f}>{f.replace("_", " ")}</option>)}
                  </select>
                </div>
                <div className="md:col-span-2 space-y-1">
                  <label className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Description</label>
                  <textarea
                    data-testid="input-description"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Brief description of the project..."
                    rows={2}
                    className="w-full bg-background border border-border px-4 py-3 font-mono text-sm text-foreground focus:outline-none focus:border-primary transition-colors resize-none"
                  />
                </div>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={handleCreate}
                  disabled={createMutation.isPending}
                  data-testid="button-submit-project"
                  className="flex items-center gap-2 bg-primary text-primary-foreground font-mono text-sm font-bold uppercase tracking-widest px-8 py-3 hover:bg-primary/90 transition-colors disabled:opacity-50"
                >
                  {createMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  Create Project
                </button>
                <button onClick={() => setShowForm(false)} className="px-8 py-3 border border-border text-muted-foreground font-mono text-sm uppercase tracking-widest hover:border-primary hover:text-foreground transition-colors">
                  Cancel
                </button>
              </div>
            </motion.div>
          )}

          {/* Projects Grid */}
          {isLoading ? (
            <div className="flex items-center justify-center py-24">
              <Loader2 className="w-8 h-8 text-primary animate-spin" />
            </div>
          ) : projects?.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 space-y-4 border border-dashed border-border">
              <FolderOpen className="w-12 h-12 text-muted-foreground/30" />
              <p className="font-mono text-sm text-muted-foreground">No projects yet. Create your first architectural project.</p>
              <button onClick={() => setShowForm(true)} className="font-mono text-sm text-primary hover:underline">
                + New Project
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {projects?.map((project, i) => (
                <motion.div
                  key={project.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.05 }}
                  data-testid={`card-project-${project.id}`}
                >
                  <Link href={`/projects/${project.id}`} className="block border border-border bg-card hover:border-primary transition-all group p-5 space-y-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="font-sans font-semibold text-foreground group-hover:text-primary transition-colors">{project.name}</h3>
                        <p className="font-mono text-xs text-muted-foreground mt-1">{project.city} · {project.buildingType.replace("_", " ")}</p>
                      </div>
                      <span className={`font-mono text-xs px-2 py-0.5 border ${statusColor(project.status)}`}>{project.status}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-3 pt-2 border-t border-border/50">
                      <div>
                        <p className="font-mono text-xs text-muted-foreground">Plot Area</p>
                        <p className="font-mono text-sm text-foreground font-bold">{project.plotArea}m²</p>
                      </div>
                      <div>
                        <p className="font-mono text-xs text-muted-foreground">Compliance</p>
                        <p className="font-mono text-sm text-primary font-bold">{project.complianceScore ?? "—"}%</p>
                      </div>
                      <div>
                        <p className="font-mono text-xs text-muted-foreground">FAR Used</p>
                        <p className="font-mono text-sm text-foreground font-bold">{project.farUtilized ?? "—"}</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-end">
                      <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />
                    </div>
                  </Link>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
