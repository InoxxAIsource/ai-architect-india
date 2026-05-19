import { Layout } from "@/components/layout";
import { useRoute, Link } from "wouter";
import { useGetProject, useDeleteProject, useUpdateProject, getGetProjectQueryKey, getListProjectsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ArrowLeft, Loader2, Trash2, ExternalLink, Shield, AlertTriangle } from "lucide-react";
import { useState } from "react";

function ComplianceBar({ label, value, max, unit = "" }: { label: string; value: number; max: number; unit?: string }) {
  const pct = Math.min((value / max) * 100, 100);
  const ok = value <= max;
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between font-mono text-xs">
        <span className="text-muted-foreground uppercase tracking-widest">{label}</span>
        <span className={ok ? "text-green-400" : "text-red-400"}>{value}{unit} / {max}{unit}</span>
      </div>
      <div className="w-full bg-background border border-border h-1.5">
        <div
          className={`h-full transition-all ${ok ? "bg-green-400" : "bg-red-400"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function ProjectDetail() {
  const [, params] = useRoute("/projects/:id");
  const id = Number(params?.id);
  const queryClient = useQueryClient();
  const { data: project, isLoading } = useGetProject(id, { query: { enabled: !!id, queryKey: getGetProjectQueryKey(id) } });
  const deleteMutation = useDeleteProject();
  const updateMutation = useUpdateProject();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");

  const handleDelete = () => {
    if (!confirm("Delete this project? This cannot be undone.")) return;
    deleteMutation.mutate({ id }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
        window.history.back();
      }
    });
  };

  const handleRename = () => {
    if (!name.trim()) return;
    updateMutation.mutate({ id, data: { name } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetProjectQueryKey(id) });
        setEditing(false);
      }
    });
  };

  if (isLoading) {
    return (
      <Layout>
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
        </div>
      </Layout>
    );
  }

  if (!project) {
    return (
      <Layout>
        <div className="flex-1 flex flex-col items-center justify-center gap-4">
          <AlertTriangle className="w-8 h-8 text-amber-400" />
          <p className="font-mono text-sm text-muted-foreground">Project not found.</p>
          <Link href="/projects" className="font-mono text-sm text-primary hover:underline">Back to Projects</Link>
        </div>
      </Layout>
    );
  }

  const spatial = project.spatialJson as Record<string, unknown> | null;
  const compliance = project.complianceScore;
  const plot = spatial?.plot as Record<string, unknown> | undefined;

  return (
    <Layout>
      <div className="flex-1 overflow-y-auto p-8">
        <div className="max-w-6xl mx-auto space-y-8">
          {/* Header */}
          <div className="flex items-start justify-between">
            <div className="space-y-2">
              <Link href="/projects" className="inline-flex items-center gap-2 font-mono text-xs text-muted-foreground hover:text-primary transition-colors uppercase tracking-widest">
                <ArrowLeft className="w-3 h-3" /> Projects
              </Link>
              {editing ? (
                <div className="flex items-center gap-3">
                  <input
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleRename()}
                    className="bg-background border border-primary px-3 py-1 font-sans text-2xl font-bold text-foreground focus:outline-none"
                  />
                  <button onClick={handleRename} disabled={updateMutation.isPending} className="font-mono text-xs text-primary hover:underline">Save</button>
                  <button onClick={() => setEditing(false)} className="font-mono text-xs text-muted-foreground hover:underline">Cancel</button>
                </div>
              ) : (
                <h1
                  data-testid="text-project-name"
                  className="font-sans text-3xl font-bold text-foreground cursor-pointer hover:text-primary transition-colors"
                  onClick={() => { setName(project.name); setEditing(true); }}
                >
                  {project.name}
                </h1>
              )}
              <p className="font-mono text-xs text-muted-foreground">{project.city} · {project.buildingType.replace("_", " ")} · {project.facing ? project.facing.replace("_", " ") + " facing" : ""}</p>
            </div>
            <div className="flex items-center gap-3">
              <Link
                href={`/regulations/${project.city.toLowerCase()}`}
                className="flex items-center gap-2 border border-border px-4 py-2 font-mono text-xs uppercase tracking-widest text-muted-foreground hover:border-primary hover:text-foreground transition-colors"
              >
                <ExternalLink className="w-3 h-3" /> {project.city} Regulations
              </Link>
              <button
                onClick={handleDelete}
                data-testid="button-delete-project"
                disabled={deleteMutation.isPending}
                className="flex items-center gap-2 border border-red-500/30 px-4 py-2 font-mono text-xs uppercase tracking-widest text-red-400 hover:border-red-500 hover:bg-red-500/10 transition-colors"
              >
                <Trash2 className="w-3 h-3" /> Delete
              </button>
            </div>
          </div>

          {/* Stats row */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: "Plot Width", value: `${project.plotWidth}m` },
              { label: "Plot Depth", value: `${project.plotDepth}m` },
              { label: "Total Area", value: `${project.plotArea}m²` },
              { label: "Floors", value: project.floors ? `G+${project.floors - 1}` : "—" },
            ].map(({ label, value }) => (
              <div key={label} className="border border-border bg-card p-4 space-y-1">
                <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">{label}</p>
                <p data-testid={`text-${label.replace(/\s/g, "-").toLowerCase()}`} className="font-mono text-xl font-bold text-foreground">{value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Compliance Panel */}
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="border border-border bg-card p-6 space-y-5">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-primary" />
                <h2 className="font-mono text-sm font-bold uppercase tracking-widest text-primary">Buildability Intelligence</h2>
              </div>
              {compliance ? (
                <div className="space-y-4">
                  <div className="text-center py-4 border border-primary/20 bg-primary/5">
                    <p className="font-mono text-4xl font-bold text-primary">{compliance}%</p>
                    <p className="font-mono text-xs text-muted-foreground mt-1 uppercase tracking-widest">Overall Compliance</p>
                  </div>
                  <ComplianceBar label="FAR Utilized" value={Number(project.farUtilized ?? 0)} max={2.5} />
                  <ComplianceBar label="Ground Coverage" value={55} max={60} unit="%" />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-12 space-y-2">
                  <p className="font-mono text-xs text-muted-foreground">Run AI analysis to generate compliance report</p>
                  <Link href="/workspace" className="font-mono text-xs text-primary hover:underline">Open Workspace →</Link>
                </div>
              )}
            </motion.div>

            {/* Spatial JSON Panel */}
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.1 } }} className="border border-border bg-card p-6 space-y-4">
              <h2 className="font-mono text-sm font-bold uppercase tracking-widest text-primary">Spatial JSON</h2>
              {spatial ? (
                <pre className="font-mono text-[10px] text-cyan-400 bg-background border border-border p-4 overflow-auto h-64 leading-relaxed">
                  {JSON.stringify({ plot: plot ?? {}, rooms: (spatial.rooms ?? []) }, null, 2)}
                </pre>
              ) : (
                <div className="flex items-center justify-center h-64 border border-dashed border-border">
                  <p className="font-mono text-xs text-muted-foreground">No spatial data generated yet</p>
                </div>
              )}
            </motion.div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
