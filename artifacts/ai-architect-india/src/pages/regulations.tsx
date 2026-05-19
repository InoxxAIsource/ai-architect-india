import { Layout } from "@/components/layout";
import { useRoute, Link } from "wouter";
import { useGetCityRegulations, useListCities, getGetCityRegulationsQueryKey, getListCitiesQueryKey } from "@workspace/api-client-react";
import { motion } from "framer-motion";
import { ArrowLeft, Loader2, AlertTriangle, ChevronRight } from "lucide-react";

function RegRow({ label, value, note }: { label: string; value: string | number | boolean; note?: string }) {
  const display = typeof value === "boolean" ? (value ? "Required" : "Not Required") : String(value);
  return (
    <div className="flex items-start justify-between py-3 border-b border-border/50">
      <div>
        <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">{label}</p>
        {note && <p className="font-mono text-[10px] text-muted-foreground/60 mt-0.5">{note}</p>}
      </div>
      <span data-testid={`text-reg-${label.replace(/\s/g, "-").toLowerCase()}`} className="font-mono text-sm font-bold text-primary">{display}</span>
    </div>
  );
}

export default function Regulations() {
  const [, params] = useRoute("/regulations/:city");
  const city = params?.city ?? "";
  const { data: reg, isLoading } = useGetCityRegulations(city, {
    query: { enabled: !!city, queryKey: getGetCityRegulationsQueryKey(city) }
  });
  const { data: cities } = useListCities({ query: { queryKey: getListCitiesQueryKey() } });

  return (
    <Layout>
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto p-8 flex gap-8">
          {/* Main content */}
          <div className="flex-1 space-y-8">
            <div className="space-y-2">
              <Link href="/" className="inline-flex items-center gap-2 font-mono text-xs text-muted-foreground hover:text-primary transition-colors uppercase tracking-widest">
                <ArrowLeft className="w-3 h-3" /> Back
              </Link>
              {isLoading ? (
                <div className="flex items-center gap-3 py-8">
                  <Loader2 className="w-5 h-5 text-primary animate-spin" />
                  <span className="font-mono text-sm text-muted-foreground">Loading regulations...</span>
                </div>
              ) : !reg ? (
                <div className="flex flex-col items-center justify-center py-24 space-y-4">
                  <AlertTriangle className="w-8 h-8 text-amber-400" />
                  <p className="font-mono text-sm text-muted-foreground">No regulations found for "{city}".</p>
                  <p className="font-mono text-xs text-muted-foreground/60">Try one of the cities listed on the right.</p>
                </div>
              ) : (
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
                  <div>
                    <p className="font-mono text-xs text-primary uppercase tracking-widest">Building Bylaws</p>
                    <h1 className="font-sans text-3xl font-bold text-foreground mt-1">{reg.city}</h1>
                    <p className="font-mono text-sm text-muted-foreground">{reg.state}, India</p>
                  </div>

                  {/* Key metrics */}
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {[
                      { label: "Max FAR", value: reg.maxFar, desc: "Floor Area Ratio" },
                      { label: "Max Height", value: `${reg.maxHeight}m`, desc: "Building Height Limit" },
                      { label: "Ground Coverage", value: reg.groundCoverageRatio ? `${(reg.groundCoverageRatio * 100).toFixed(0)}%` : "—", desc: "Max Coverage Ratio" },
                    ].map(({ label, value, desc }) => (
                      <div key={label} className="border border-border bg-card p-4 space-y-1">
                        <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">{label}</p>
                        <p className="font-mono text-3xl font-bold text-primary">{value}</p>
                        <p className="font-mono text-[10px] text-muted-foreground/60">{desc}</p>
                      </div>
                    ))}
                  </div>

                  {/* Detailed table */}
                  <div className="border border-border bg-card p-6 space-y-1">
                    <h2 className="font-mono text-xs font-bold uppercase tracking-widest text-primary mb-4">Setback Requirements</h2>
                    <RegRow label="Front Setback" value={`${reg.minSetbackFront}m`} note="Minimum distance from front boundary" />
                    <RegRow label="Side Setback" value={`${reg.minSetbackSide}m`} note="Each side" />
                    <RegRow label="Rear Setback" value={`${reg.minSetbackRear}m`} note="From rear boundary" />
                  </div>

                  <div className="border border-border bg-card p-6 space-y-1">
                    <h2 className="font-mono text-xs font-bold uppercase tracking-widest text-primary mb-4">Parking & Compliance</h2>
                    <RegRow label="Parking" value={reg.parkingRequired} />
                    {reg.parkingRatio && <RegRow label="Parking Ratio" value={`${reg.parkingRatio} per unit`} />}
                    <RegRow label="Max FAR" value={reg.maxFar} note="Floor Area Ratio limit" />
                    <RegRow label="Height Limit" value={`${reg.maxHeight}m`} />
                  </div>

                  {reg.notes && (
                    <div className="border border-amber-400/20 bg-amber-400/5 p-4 space-y-2">
                      <p className="font-mono text-xs text-amber-400 uppercase tracking-widest">Notes</p>
                      <p className="font-sans text-sm text-muted-foreground">{reg.notes}</p>
                    </div>
                  )}
                </motion.div>
              )}
            </div>
          </div>

          {/* City sidebar */}
          <div className="w-56 shrink-0">
            <div className="border border-border bg-card p-4 space-y-1 sticky top-8">
              <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest mb-3">All Cities</p>
              {cities?.map((c) => (
                <Link
                  key={c.slug}
                  href={`/regulations/${c.slug}`}
                  data-testid={`link-city-${c.slug}`}
                  className={`flex items-center justify-between py-2 px-3 font-mono text-xs transition-colors ${
                    c.slug === city
                      ? "bg-primary/10 text-primary border-l-2 border-primary"
                      : "text-muted-foreground hover:text-foreground hover:bg-card"
                  }`}
                >
                  {c.city}
                  <ChevronRight className="w-3 h-3" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
