import { STYLE_LABEL } from "@/lib/types";
import type { RoomAnalysis } from "@/lib/types";

function Chip({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel-2 px-3.5 py-2.5">
      <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted">
        {label}
      </p>
      <p className="mt-0.5 text-sm">{value}</p>
    </div>
  );
}

export default function RoomProfile({ analysis }: { analysis: RoomAnalysis }) {
  return (
    <section className="fade-up rounded-3xl border border-line bg-panel p-6">
      <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
        Room profile
        <span className="h-px flex-1 bg-line" />
      </div>
      <p className="mt-3 font-display text-lg leading-snug">{analysis.summary}</p>

      <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Chip label="Style" value={STYLE_LABEL[analysis.style]} />
        <Chip label="Room" value={analysis.roomType} />
        <Chip label="Mood" value={analysis.mood} />
        <Chip label="Light" value={analysis.lighting} />
        <Chip label="Floor" value={analysis.floorTone} />
      </div>

      <div className="mt-5">
        <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted">
          Palette
        </p>
        <div className="mt-2 flex gap-2">
          {analysis.palette.map((hex) => (
            <div key={hex} className="group/swatch flex-1">
              <div
                className="h-12 rounded-lg border border-line"
                style={{ background: hex }}
              />
              <p className="mt-1 text-center text-[10px] text-muted">{hex}</p>
            </div>
          ))}
        </div>
      </div>

      {analysis.detected.length > 0 && (
        <div className="mt-5">
          <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted">
            Already in the room
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {analysis.detected.map((d) => (
              <span
                key={d}
                className="rounded-full border border-line bg-panel-2 px-3 py-1 text-xs text-muted"
              >
                {d}
              </span>
            ))}
          </div>
        </div>
      )}

      {analysis.openSpots.length > 0 && (
        <div className="mt-5 rounded-xl bg-accent-soft px-4 py-3">
          <p className="text-sm text-accent">
            {analysis.openSpots.length} open spot
            {analysis.openSpots.length > 1 ? "s" : ""} found —{" "}
            {analysis.openSpots.map((s) => s.hint).join(" · ")}
          </p>
        </div>
      )}
    </section>
  );
}
