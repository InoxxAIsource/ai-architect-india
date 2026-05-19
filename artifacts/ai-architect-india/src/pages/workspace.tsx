import { Layout } from "@/components/layout";
import { useState } from "react";
import { useGenerateArchitecture, useListGenerations, getListGenerationsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Zap, History, Code, Search, Layers, Box } from "lucide-react";
import { motion } from "framer-motion";

export default function Workspace() {
  const [prompt, setPrompt] = useState("");
  const queryClient = useQueryClient();
  const generateMutation = useGenerateArchitecture();
  const { data: history } = useListGenerations({ query: { queryKey: getListGenerationsQueryKey() } });

  const handleGenerate = () => {
    if (!prompt.trim()) return;
    generateMutation.mutate({ data: { prompt } }, {
      onSuccess: () => {
        setPrompt("");
        queryClient.invalidateQueries({ queryKey: getListGenerationsQueryKey() });
      }
    });
  };

  return (
    <Layout>
      <div className="flex-1 flex h-full overflow-hidden bg-background">
        {/* Left Panel: Assistant & History */}
        <div className="w-80 border-r border-border flex flex-col bg-card">
          <div className="p-4 border-b border-border bg-background">
            <h2 className="font-mono text-sm font-bold uppercase tracking-widest text-primary flex items-center gap-2">
              <History className="w-4 h-4" /> Generation History
            </h2>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {history?.map((gen) => (
              <div key={gen.id} className="p-3 border border-border bg-background cursor-pointer hover:border-primary transition-colors group">
                <p className="font-sans text-sm text-foreground line-clamp-2 mb-2">{gen.prompt}</p>
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className={`px-2 py-0.5 ${
                    gen.status === 'completed' ? 'text-[#00FF00] bg-[#00FF00]/10' : 
                    gen.status === 'processing' ? 'text-primary bg-primary/10' : 
                    'text-muted-foreground bg-muted'
                  }`}>
                    {gen.status}
                  </span>
                  <span className="text-muted-foreground group-hover:text-primary transition-colors">
                    {new Date(gen.createdAt).toLocaleDateString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Center Panel: Canvas & Prompt */}
        <div className="flex-1 flex flex-col relative overflow-hidden">
          {/* Top Console */}
          <div className="absolute top-4 left-4 right-4 z-20">
            <div className="bg-card border border-border shadow-2xl p-2 flex gap-2">
              <input 
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe your plot: e.g., '40x60 plot in Bangalore, residential, 3 floors'"
                className="flex-1 bg-background border border-border px-4 py-3 font-mono text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
                onKeyDown={(e) => e.key === 'Enter' && handleGenerate()}
              />
              <button 
                onClick={handleGenerate}
                disabled={generateMutation.isPending}
                className="bg-primary text-primary-foreground font-mono font-bold uppercase tracking-widest px-6 flex items-center justify-center gap-2 hover:bg-primary/90 transition-colors disabled:opacity-50"
              >
                {generateMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                Run
              </button>
            </div>
          </div>

          {/* Canvas Area */}
          <div className="flex-1 relative flex items-center justify-center bg-background/50">
            {/* Grid background is inherited from Layout's BlueprintGrid, but let's add coordinate axes */}
            <div className="absolute top-0 left-0 bottom-0 w-8 border-r border-border bg-card flex flex-col items-center py-24 font-mono text-[10px] text-muted-foreground/50 space-y-8">
              <span>0</span><span>10</span><span>20</span><span>30</span><span>40</span>
            </div>
            <div className="absolute top-0 left-0 right-0 h-8 border-b border-border bg-card flex items-center px-24 font-mono text-[10px] text-muted-foreground/50 space-x-8">
              <span>0</span><span>10</span><span>20</span><span>30</span><span>40</span>
            </div>

            <div className="text-center space-y-4">
              <Box className="w-16 h-16 text-muted-foreground/20 mx-auto" />
              <p className="font-mono text-sm text-muted-foreground/50">Awaiting spatial computation...</p>
            </div>
          </div>
        </div>

        {/* Right Panel: Intelligence */}
        <div className="w-96 border-l border-border flex flex-col bg-card">
          <div className="p-4 border-b border-border bg-background">
            <h2 className="font-mono text-sm font-bold uppercase tracking-widest text-primary flex items-center gap-2">
              <Layers className="w-4 h-4" /> Buildability Intelligence
            </h2>
          </div>
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            <div className="space-y-2">
              <h3 className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Compliance Status</h3>
              <div className="h-12 border border-border bg-background flex items-center justify-center text-muted-foreground font-mono text-sm">
                No active generation
              </div>
            </div>
            <div className="space-y-2">
              <h3 className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Spatial JSON</h3>
              <div className="bg-background border border-border p-4 h-64 overflow-y-auto">
                <pre className="font-mono text-[10px] text-[#00FFFF]">
                  {`{\n  "status": "idle",\n  "system": "AI Architect Engine"\n}`}
                </pre>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
