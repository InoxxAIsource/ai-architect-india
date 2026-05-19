import React, { useState } from "react";
import { X, Check } from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────

export type PlotShape =
  | "rectangular" | "square" | "corner" | "l_shaped" | "narrow" | "wide_frontage";

export type BuildingStyle =
  | "modern_minimal" | "contemporary" | "luxury_villa"
  | "scandinavian" | "tropical" | "neo_classical";

export interface ArchitecturalRequirements {
  plot: {
    width: number; depth: number;
    unit: "ft" | "m";
    shape: PlotShape;
    facing: "north" | "south" | "east" | "west";
  };
  floors: number;
  rooms: Record<string, number>;
  style: BuildingStyle | "";
  vastu: boolean;
  parking: number;
  specialRequirements: string;
}

export interface RequirementsModalProps {
  initialRequirements: ArchitecturalRequirements;
  originalPrompt: string;
  onConfirm: (req: ArchitecturalRequirements, builtPrompt: string) => void;
  onCancel: () => void;
  onDirect: () => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const CITIES = [
  "lucknow", "noida", "delhi", "mumbai", "bangalore",
  "hyderabad", "pune", "chennai", "jaipur", "kolkata",
];

export function parsePromptToRequirements(prompt: string): ArchitecturalRequirements {
  const sizeMatch = prompt.match(/(\d+)\s*[xX×]\s*(\d+)/);
  const rawW = sizeMatch ? Number(sizeMatch[1]) : 30;
  const rawD = sizeMatch ? Number(sizeMatch[2]) : 40;

  const hasMeters = /\d+\s*(?:m\b|mt\b|meter|metre)/i.test(prompt);
  const unit: "ft" | "m" = hasMeters ? "m" : "ft";

  const FACINGS = ["north", "south", "east", "west"] as const;
  const facing = FACINGS.find(
    (f) =>
      prompt.toLowerCase().includes(f + "-facing") ||
      prompt.toLowerCase().includes(f + " facing"),
  ) ?? "north";

  const WORD_NUM: Record<string, number> = {
    one: 1, single: 1, two: 2, double: 2, duplex: 2,
    three: 3, triple: 3, four: 4, five: 5,
  };
  const gPlus = prompt.match(/[Gg]\s*\+\s*(\d)/);
  const digitFloor = prompt.match(/(\d+)\s*(?:floor|storey|story|level)s?/i);
  const wordFloor = prompt.match(
    /\b(one|single|two|double|duplex|three|triple|four|five)\b[\s-]*(?:floor|storey|story|level)?s?\b/i,
  );
  const floors = gPlus
    ? Number(gPlus[1]) + 1
    : digitFloor
      ? Math.max(1, Math.min(Number(digitFloor[1]), 5))
      : wordFloor
        ? (WORD_NUM[wordFloor[1].toLowerCase()] ?? 1)
        : /\bduplex\b/i.test(prompt) ? 2 : 1;

  const bhkMatch = prompt.match(/(\d)\s*[Bb][Hh][Kk]/);
  const bedMatch = prompt.match(/(\d)\s*(?:bed(?:room)?s?)/i);
  const numBed = bhkMatch ? Number(bhkMatch[1]) : bedMatch ? Number(bedMatch[1]) : (floors >= 2 ? 3 : 2);

  const vastu = /vastu/i.test(prompt);

  return {
    plot: { width: rawW, depth: rawD, unit, shape: "rectangular", facing },
    floors,
    rooms: {
      bedroom: Math.max(0, numBed - 1),
      master_bedroom: 1,
      living_room: 1,
      kitchen: 1,
      dining_room: 1,
      bathroom: Math.max(1, numBed - 1),
      pooja_room: vastu ? 1 : 0,
      utility: 1,
    },
    style: "modern_minimal",
    vastu,
    parking: 1,
    specialRequirements: "",
  };
}

export function buildPromptFromRequirements(
  req: ArchitecturalRequirements,
  originalPrompt: string,
): string {
  const { plot, floors, rooms, style, vastu, parking, specialRequirements } = req;

  const totalBedrooms =
    (rooms.bedroom ?? 0) +
    (rooms.master_bedroom ?? 0) +
    (rooms.guest_bedroom ?? 0) +
    (rooms.kids_room ?? 0);

  const floorsStr = floors === 1 ? "ground floor" : `G+${floors - 1}`;
  const city = CITIES.find((c) => originalPrompt.toLowerCase().includes(c)) ?? "";

  const dimStr =
    plot.unit === "m"
      ? `${plot.width}x${plot.depth}m`
      : `${plot.width}x${plot.depth}ft`;

  const parts: string[] = [dimStr, `${plot.facing}-facing`, floorsStr];
  if (totalBedrooms > 0) parts.push(`${totalBedrooms}BHK`);
  if (city) parts.push(`in ${city}`);

  const extras: string[] = [];
  if (rooms.pooja_room) extras.push("pooja room");
  if (rooms.study_room) extras.push("study room");
  if (rooms.home_office) extras.push("home office");
  if (rooms.guest_bedroom) extras.push(`${rooms.guest_bedroom} guest bedroom`);
  if (rooms.kids_room) extras.push(`${rooms.kids_room} kids room`);
  if (rooms.servant_room) extras.push("servant room");
  if (rooms.store_room) extras.push("store room");
  if (rooms.walk_in_closet) extras.push("walk-in closet");
  if (rooms.home_office) extras.push("home office");
  if (rooms.balcony) extras.push(`${rooms.balcony} balcony`);
  if (rooms.terrace) extras.push("terrace");
  if (parking > 0) extras.push(`${parking} car parking`);
  if (vastu) extras.push("vastu compliant");
  if (style) extras.push(`${style.replace(/_/g, " ")} style`);
  if (plot.shape !== "rectangular") extras.push(`${plot.shape.replace(/_/g, " ")} plot`);
  if (specialRequirements.trim()) extras.push(specialRequirements.trim());
  if (extras.length > 0) parts.push("with " + extras.join(", "));

  return parts.join(" ");
}

// ─── Room definitions ─────────────────────────────────────────────────────────

const ROOMS_PRIMARY = [
  { key: "master_bedroom", label: "Master Bedroom", code: "MB", color: "#dbeafe" },
  { key: "bedroom",        label: "Bedroom",        code: "BR", color: "#dbeafe" },
  { key: "guest_bedroom",  label: "Guest Bedroom",  code: "GB", color: "#dbeafe" },
  { key: "kids_room",      label: "Kids Room",      code: "KR", color: "#dbeafe" },
  { key: "living_room",    label: "Living Room",    code: "LR", color: "#dcfce7" },
  { key: "dining_room",    label: "Dining Room",    code: "DR", color: "#dcfce7" },
  { key: "kitchen",        label: "Kitchen",        code: "KT", color: "#fef3c7" },
  { key: "bathroom",       label: "Full Bathroom",  code: "BA", color: "#f0fdf4" },
  { key: "powder_room",    label: "Powder Room",    code: "PR", color: "#f0fdf4" },
  { key: "utility",        label: "Utility / Laundry", code: "UT", color: "#f9fafb" },
];

const ROOMS_SECONDARY = [
  { key: "pooja_room",     label: "Pooja Room",     code: "PJ", color: "#fff7ed" },
  { key: "study_room",     label: "Study Room",     code: "ST", color: "#f0f9ff" },
  { key: "home_office",    label: "Home Office",    code: "HO", color: "#f0f9ff" },
  { key: "walk_in_closet", label: "Walk-in Closet", code: "WC", color: "#faf5ff" },
  { key: "balcony",        label: "Balcony",        code: "BL", color: "#f0fdf4" },
  { key: "terrace",        label: "Terrace",        code: "TR", color: "#f0fdf4" },
  { key: "servant_room",   label: "Servant Room",   code: "SR", color: "#f9fafb" },
  { key: "store_room",     label: "Store Room",     code: "SO", color: "#f9fafb" },
];

// ─── Shape options ─────────────────────────────────────────────────────────────

const SHAPES: { key: PlotShape; label: string }[] = [
  { key: "rectangular",  label: "Rectangular" },
  { key: "square",       label: "Square" },
  { key: "corner",       label: "Corner Plot" },
  { key: "l_shaped",     label: "L-Shaped" },
  { key: "narrow",       label: "Narrow" },
  { key: "wide_frontage", label: "Wide Front" },
];

function ShapeIcon({ shape }: { shape: PlotShape }) {
  const base = { fill: "none", stroke: "currentColor", strokeWidth: 1.8 };
  const icons: Record<PlotShape, React.ReactElement> = {
    rectangular:  <rect {...base} x="3" y="11" width="34" height="18" />,
    square:       <rect {...base} x="6" y="6" width="28" height="28" />,
    corner:       <path {...base} d="M4 4 L36 4 L36 20 L20 20 L20 36 L4 36 Z" />,
    l_shaped:     <path {...base} d="M4 4 L22 4 L22 20 L36 20 L36 36 L4 36 Z" />,
    narrow:       <rect {...base} x="14" y="3" width="12" height="34" />,
    wide_frontage: <rect {...base} x="3" y="13" width="34" height="14" />,
  };
  return (
    <svg width="40" height="40" viewBox="0 0 40 40">
      {icons[shape]}
    </svg>
  );
}

// ─── Style options ─────────────────────────────────────────────────────────────

const STYLES: { key: BuildingStyle; label: string; accent: string }[] = [
  { key: "modern_minimal",  label: "Modern Minimal",  accent: "#1f2937" },
  { key: "contemporary",    label: "Contemporary",    accent: "#374151" },
  { key: "luxury_villa",    label: "Luxury Villa",    accent: "#b45309" },
  { key: "scandinavian",    label: "Scandinavian",    accent: "#64748b" },
  { key: "tropical",        label: "Tropical",        accent: "#047857" },
  { key: "neo_classical",   label: "Neo Classical",   accent: "#6d28d9" },
];

// ─── Sub-components ───────────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "#9ca3af", marginBottom: 12 }}>
      {children}
    </div>
  );
}

function Divider() {
  return <div style={{ height: 1, background: "#f3f4f6", margin: "24px 0" }} />;
}

function Stepper({ value, min = 0, max = 8, onChange }: {
  value: number; min?: number; max?: number; onChange: (v: number) => void;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <button
        onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min}
        style={{ width: 26, height: 26, borderRadius: "50%", border: "1.5px solid #e5e7eb", background: value <= min ? "#f9fafb" : "#fff", color: value <= min ? "#d1d5db" : "#374151", cursor: value <= min ? "not-allowed" : "pointer", fontSize: 15, lineHeight: "1", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        −
      </button>
      <span style={{ width: 18, textAlign: "center", fontSize: 14, fontWeight: 600, color: value > 0 ? "#111827" : "#9ca3af", fontFamily: "monospace" }}>
        {value}
      </span>
      <button
        onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max}
        style={{ width: 26, height: 26, borderRadius: "50%", border: "1.5px solid #e5e7eb", background: value >= max ? "#f9fafb" : "#111827", color: value >= max ? "#d1d5db" : "#fff", cursor: value >= max ? "not-allowed" : "pointer", fontSize: 15, lineHeight: "1", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        +
      </button>
    </div>
  );
}

function RoomRow({ roomKey, label, code, color, value, onChange }: {
  roomKey: string; label: string; code: string; color: string;
  value: number; onChange: (v: number) => void;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid #f9fafb" }}>
      <div style={{ width: 28, height: 28, borderRadius: 5, background: value > 0 ? color : "#f9fafb", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 8, fontWeight: 700, color: value > 0 ? "#374151" : "#d1d5db", letterSpacing: "0.04em", flexShrink: 0, transition: "all 0.15s" }}>
        {code}
      </div>
      <span style={{ flex: 1, fontSize: 12, color: value > 0 ? "#111827" : "#9ca3af", fontWeight: value > 0 ? 500 : 400, transition: "color 0.15s" }}>
        {label}
      </span>
      <Stepper value={value} onChange={onChange} />
    </div>
  );
}

// ─── Live summary ──────────────────────────────────────────────────────────────

function SummaryCard({ req, originalPrompt }: { req: ArchitecturalRequirements; originalPrompt: string }) {
  const totalBeds =
    (req.rooms.bedroom ?? 0) +
    (req.rooms.master_bedroom ?? 0) +
    (req.rooms.guest_bedroom ?? 0) +
    (req.rooms.kids_room ?? 0);
  const totalBaths = (req.rooms.bathroom ?? 0) + (req.rooms.powder_room ?? 0);
  const city = CITIES.find((c) => originalPrompt.toLowerCase().includes(c));
  const floorsLabel = req.floors === 1 ? "Ground Floor" : `G+${req.floors - 1} (${req.floors} floors)`;
  const STANDARD_ROOMS = ["bedroom","master_bedroom","guest_bedroom","kids_room","bathroom","powder_room","living_room","kitchen","dining_room","utility"];
  const specialRoomsList = Object.entries(req.rooms)
    .filter(([k, n]) => n > 0 && !STANDARD_ROOMS.includes(k))
    .map(([k, n]) => `${n > 1 ? n + " " : ""}${k.replace(/_/g, " ")}`);

  return (
    <div style={{ background: "#fafafa", border: "1px solid #f0f0f0", borderRadius: 10, padding: "20px 18px" }}>
      <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.12em", color: "#9ca3af", textTransform: "uppercase", marginBottom: 16 }}>
        Project Summary
      </div>
      <SummaryRow label="Plot" value={`${req.plot.width}×${req.plot.depth} ${req.plot.unit} · ${req.plot.facing}-facing`} />
      <SummaryRow label="Shape" value={req.plot.shape.replace(/_/g, " ")} />
      <SummaryRow label="Floors" value={floorsLabel} />
      {totalBeds > 0 && <SummaryRow label="Bedrooms" value={`${totalBeds} BHK`} />}
      {totalBaths > 0 && <SummaryRow label="Bathrooms" value={`${totalBaths}`} />}
      {req.rooms.living_room ? <SummaryRow label="Living" value="1 Living Room" /> : null}
      {req.rooms.kitchen ? <SummaryRow label="Kitchen" value="1 Kitchen" /> : null}
      {specialRoomsList.length > 0 && (
        <SummaryRow label="Also" value={specialRoomsList.slice(0, 3).join(", ")} />
      )}
      {req.parking > 0 && <SummaryRow label="Parking" value={`${req.parking} car`} />}
      {req.style && <SummaryRow label="Style" value={req.style.replace(/_/g, " ")} />}
      {req.vastu && <SummaryRow label="Vastu" value="Enabled" highlight />}
      {city && <SummaryRow label="City" value={city.charAt(0).toUpperCase() + city.slice(1)} />}
      {req.specialRequirements && (
        <SummaryRow label="Notes" value={req.specialRequirements.slice(0, 60) + (req.specialRequirements.length > 60 ? "…" : "")} />
      )}
    </div>
  );
}

function SummaryRow({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 8 }}>
      <span style={{ fontSize: 10, color: "#9ca3af", flexShrink: 0, width: 60 }}>{label}</span>
      <span style={{ fontSize: 11, color: highlight ? "#d97706" : "#111827", fontWeight: highlight ? 600 : 400, flex: 1 }}>{value}</span>
    </div>
  );
}

// ─── Main modal ───────────────────────────────────────────────────────────────

export default function RequirementsModal({ initialRequirements, originalPrompt, onConfirm, onCancel, onDirect }: RequirementsModalProps) {
  const [req, setReq] = useState<ArchitecturalRequirements>(initialRequirements);
  const [showSecondary, setShowSecondary] = useState(false);

  const setRoom = (key: string, value: number) =>
    setReq((r) => ({ ...r, rooms: { ...r.rooms, [key]: Math.max(0, value) } }));

  const builtPrompt = buildPromptFromRequirements(req, originalPrompt);

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 1000,
      background: "rgba(0,0,0,0.35)", backdropFilter: "blur(3px)",
      display: "flex", alignItems: "center", justifyContent: "center",
      padding: "20px",
    }}>
      <div style={{
        background: "#ffffff", borderRadius: 14, boxShadow: "0 24px 80px rgba(0,0,0,0.15)",
        width: "100%", maxWidth: 900, maxHeight: "90vh",
        display: "flex", flexDirection: "column", overflow: "hidden",
      }}>

        {/* ── Header ── */}
        <div style={{ padding: "20px 28px 18px", borderBottom: "1px solid #f3f4f6", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: "#111827", letterSpacing: "-0.01em" }}>
                Refine Architectural Requirements
              </div>
              <div style={{ fontSize: 12, color: "#9ca3af", marginTop: 3 }}>
                Help AI generate a better buildable layout
              </div>
            </div>
            <button onClick={onCancel} style={{ padding: 6, borderRadius: 6, border: "none", background: "none", cursor: "pointer", color: "#9ca3af", display: "flex", alignItems: "center" }}>
              <X size={18} />
            </button>
          </div>
        </div>

        {/* ── Body ── */}
        <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}>

          {/* Left: scrollable sections */}
          <div style={{ flex: "0 0 58%", overflowY: "auto", padding: "24px 28px", borderRight: "1px solid #f3f4f6" }}>

            {/* FLOORS */}
            <SectionLabel>Number of Floors</SectionLabel>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 0 }}>
              {[
                { v: 1, label: "Ground" },
                { v: 2, label: "G+1" },
                { v: 3, label: "G+2" },
                { v: 4, label: "G+3" },
              ].map(({ v, label }) => (
                <button key={v} onClick={() => setReq((r) => ({ ...r, floors: v }))}
                  style={{ padding: "7px 16px", borderRadius: 7, fontSize: 12, fontWeight: 500, border: `1.5px solid ${req.floors === v ? "#111827" : "#e5e7eb"}`, background: req.floors === v ? "#111827" : "#fff", color: req.floors === v ? "#fff" : "#374151", cursor: "pointer", transition: "all 0.12s" }}>
                  {label}
                </button>
              ))}
            </div>

            <Divider />

            {/* PLOT DIMENSIONS */}
            <SectionLabel>Plot Dimensions</SectionLabel>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div>
                  <div style={{ fontSize: 9, color: "#9ca3af", marginBottom: 4 }}>WIDTH</div>
                  <input type="number" value={req.plot.width} min={10} max={200}
                    onChange={(e) => setReq((r) => ({ ...r, plot: { ...r.plot, width: Math.max(10, Number(e.target.value)) } }))}
                    style={{ width: 72, border: "1.5px solid #e5e7eb", borderRadius: 7, padding: "7px 10px", fontSize: 14, fontWeight: 600, color: "#111827", outline: "none", textAlign: "center" }} />
                </div>
                <span style={{ color: "#d1d5db", fontSize: 18, paddingTop: 16 }}>×</span>
                <div>
                  <div style={{ fontSize: 9, color: "#9ca3af", marginBottom: 4 }}>DEPTH</div>
                  <input type="number" value={req.plot.depth} min={10} max={200}
                    onChange={(e) => setReq((r) => ({ ...r, plot: { ...r.plot, depth: Math.max(10, Number(e.target.value)) } }))}
                    style={{ width: 72, border: "1.5px solid #e5e7eb", borderRadius: 7, padding: "7px 10px", fontSize: 14, fontWeight: 600, color: "#111827", outline: "none", textAlign: "center" }} />
                </div>
              </div>
              <div>
                <div style={{ fontSize: 9, color: "#9ca3af", marginBottom: 4 }}>UNIT</div>
                <div style={{ display: "flex", background: "#f3f4f6", borderRadius: 7, padding: 2 }}>
                  {(["ft", "m"] as const).map((u) => (
                    <button key={u} onClick={() => setReq((r) => ({ ...r, plot: { ...r.plot, unit: u } }))}
                      style={{ padding: "5px 14px", borderRadius: 6, border: "none", background: req.plot.unit === u ? "#fff" : "transparent", color: req.plot.unit === u ? "#111827" : "#9ca3af", fontWeight: req.plot.unit === u ? 600 : 400, fontSize: 12, cursor: "pointer", boxShadow: req.plot.unit === u ? "0 1px 3px rgba(0,0,0,0.08)" : "none", transition: "all 0.12s" }}>
                      {u}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 9, color: "#9ca3af", marginBottom: 4 }}>FACING</div>
                <div style={{ display: "flex", gap: 5 }}>
                  {(["north", "south", "east", "west"] as const).map((f) => (
                    <button key={f} onClick={() => setReq((r) => ({ ...r, plot: { ...r.plot, facing: f } }))}
                      style={{ padding: "5px 9px", borderRadius: 6, fontSize: 11, border: `1.5px solid ${req.plot.facing === f ? "#111827" : "#e5e7eb"}`, background: req.plot.facing === f ? "#111827" : "#fff", color: req.plot.facing === f ? "#fff" : "#6b7280", cursor: "pointer", textTransform: "capitalize" }}>
                      {f.charAt(0).toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <Divider />

            {/* FLOOR PLAN SHAPE */}
            <SectionLabel>Floor Plan Shape</SectionLabel>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {SHAPES.map(({ key, label }) => (
                <button key={key} onClick={() => setReq((r) => ({ ...r, plot: { ...r.plot, shape: key } }))}
                  style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "10px 12px", borderRadius: 9, border: `1.5px solid ${req.plot.shape === key ? "#111827" : "#e5e7eb"}`, background: req.plot.shape === key ? "#f8f8f8" : "#fff", color: req.plot.shape === key ? "#111827" : "#9ca3af", cursor: "pointer", transition: "all 0.12s", minWidth: 72 }}>
                  <ShapeIcon shape={key} />
                  <span style={{ fontSize: 10, fontWeight: 500 }}>{label}</span>
                </button>
              ))}
            </div>

            <Divider />

            {/* ROOMS — PRIMARY */}
            <SectionLabel>Room Requirements</SectionLabel>
            <div>
              {ROOMS_PRIMARY.map(({ key, label, code, color }) => (
                <RoomRow key={key} roomKey={key} label={label} code={code} color={color}
                  value={req.rooms[key] ?? 0}
                  onChange={(v) => setRoom(key, v)} />
              ))}
            </div>

            {/* ROOMS — SECONDARY */}
            <button onClick={() => setShowSecondary((s) => !s)}
              style={{ marginTop: 10, fontSize: 11, color: "#6b7280", background: "none", border: "none", cursor: "pointer", padding: "6px 0", display: "flex", alignItems: "center", gap: 4 }}>
              <span>{showSecondary ? "▾" : "▸"}</span>
              {showSecondary ? "Hide" : "Show"} additional rooms
            </button>
            {showSecondary && (
              <div style={{ marginTop: 4 }}>
                {ROOMS_SECONDARY.map(({ key, label, code, color }) => (
                  <RoomRow key={key} roomKey={key} label={label} code={code} color={color}
                    value={req.rooms[key] ?? 0}
                    onChange={(v) => setRoom(key, v)} />
                ))}
              </div>
            )}

            <Divider />

            {/* ARCHITECTURAL STYLE */}
            <SectionLabel>Architectural Style</SectionLabel>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {STYLES.map(({ key, label, accent }) => (
                <button key={key} onClick={() => setReq((r) => ({ ...r, style: key }))}
                  style={{ padding: "8px 14px", borderRadius: 8, fontSize: 11, fontWeight: 500, border: `1.5px solid ${req.style === key ? accent : "#e5e7eb"}`, background: req.style === key ? "#fff" : "#fff", color: req.style === key ? accent : "#9ca3af", cursor: "pointer", position: "relative", overflow: "hidden", transition: "all 0.12s" }}>
                  {req.style === key && (
                    <span style={{ position: "absolute", top: 0, left: 0, right: 0, height: 2, background: accent }} />
                  )}
                  {label}
                </button>
              ))}
            </div>

            <Divider />

            {/* VASTU + PARKING */}
            <div style={{ display: "flex", gap: 32, flexWrap: "wrap" }}>
              <div>
                <SectionLabel>Vastu Compliance</SectionLabel>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <button onClick={() => setReq((r) => ({ ...r, vastu: !r.vastu }))}
                    style={{ width: 44, height: 24, borderRadius: 12, border: "none", background: req.vastu ? "#d97706" : "#e5e7eb", position: "relative", cursor: "pointer", transition: "background 0.2s", flexShrink: 0 }}>
                    <span style={{ position: "absolute", top: 2, left: req.vastu ? 22 : 2, width: 20, height: 20, borderRadius: "50%", background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,0.2)", transition: "left 0.2s" }} />
                  </button>
                  <span style={{ fontSize: 12, color: req.vastu ? "#d97706" : "#9ca3af", fontWeight: req.vastu ? 600 : 400 }}>
                    {req.vastu ? "Vastu enabled" : "Disabled"}
                  </span>
                </div>
                {req.vastu && (
                  <div style={{ marginTop: 10, fontSize: 11, color: "#6b7280", lineHeight: 1.6 }}>
                    Kitchen → SE · Pooja → NE<br />
                    Master Bed → SW · Entrance → N/E
                  </div>
                )}
              </div>
              <div>
                <SectionLabel>Parking</SectionLabel>
                <div style={{ display: "flex", gap: 6 }}>
                  {[0, 1, 2].map((n) => (
                    <button key={n} onClick={() => setReq((r) => ({ ...r, parking: n }))}
                      style={{ padding: "7px 14px", borderRadius: 7, fontSize: 12, fontWeight: 500, border: `1.5px solid ${req.parking === n ? "#111827" : "#e5e7eb"}`, background: req.parking === n ? "#111827" : "#fff", color: req.parking === n ? "#fff" : "#374151", cursor: "pointer" }}>
                      {n === 0 ? "None" : `${n} car`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <Divider />

            {/* ADDITIONAL REQUIREMENTS */}
            <SectionLabel>Additional Requirements</SectionLabel>
            <textarea
              value={req.specialRequirements}
              onChange={(e) => setReq((r) => ({ ...r, specialRequirements: e.target.value }))}
              placeholder="e.g. double-height living, large balcony, elderly-friendly, home theatre, basement parking…"
              rows={3}
              style={{ width: "100%", boxSizing: "border-box", border: "1.5px solid #e5e7eb", borderRadius: 8, padding: "10px 12px", fontSize: 12, color: "#374151", lineHeight: 1.6, resize: "none", outline: "none", fontFamily: "inherit", background: "#fafafa" }}
            />
          </div>

          {/* Right: sticky summary + confirm */}
          <div style={{ flex: "0 0 42%", padding: "24px 28px", display: "flex", flexDirection: "column", gap: 16, overflowY: "auto" }}>

            <SummaryCard req={req} originalPrompt={originalPrompt} />

            <div style={{ fontSize: 10, color: "#9ca3af", background: "#f9fafb", borderRadius: 7, padding: "10px 12px", lineHeight: 1.6, wordBreak: "break-word" }}>
              <span style={{ fontWeight: 600, color: "#6b7280" }}>Prompt: </span>{builtPrompt}
            </div>

            <button onClick={() => onConfirm(req, builtPrompt)}
              style={{ width: "100%", padding: "13px 20px", borderRadius: 9, border: "none", background: "#111827", color: "#ffffff", fontSize: 13, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, letterSpacing: "0.01em", transition: "opacity 0.15s" }}>
              Generate Layout
              <span style={{ fontSize: 16 }}>→</span>
            </button>

            <button onClick={onDirect}
              style={{ width: "100%", padding: "9px 20px", borderRadius: 9, border: "1.5px solid #e5e7eb", background: "#fff", color: "#6b7280", fontSize: 12, cursor: "pointer", transition: "all 0.12s" }}>
              Generate with original prompt
            </button>

            <div style={{ fontSize: 10, color: "#d1d5db", textAlign: "center", lineHeight: 1.5 }}>
              Requirements are converted to a structured architectural brief before generation.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
