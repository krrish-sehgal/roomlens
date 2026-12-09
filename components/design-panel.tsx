"use client";

import type { RoomDesign, SlotPick, StanzaProduct } from "@/lib/types";

function rupees(n: number) {
  return `₹${n.toLocaleString("en-IN")}`;
}

export default function DesignPanel({
  design,
  fallback,
  onSwap,
  onPlace,
  busySku,
}: {
  design: RoomDesign;
  fallback?: string;
  onSwap: (slotId: string, pick: SlotPick) => void;
  onPlace: (product: StanzaProduct) => void;
  busySku?: string;
}) {
  const total = design.totalChosen;
  const over = total > design.budget;
  const pct = Math.min(120, Math.round((total / design.budget) * 100));

  return (
    <section className="fade-up rounded-3xl border border-accent/30 bg-panel p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-accent">
            Your design
          </p>
          <h2 className="mt-1 font-display text-2xl">{design.name}</h2>
          {design.concept && (
            <p className="mt-1 max-w-md text-sm text-muted">{design.concept}</p>
          )}
        </div>
        <div className="text-right">
          <p className={`font-display text-xl ${over ? "text-accent" : ""}`}>
            {rupees(total)}
          </p>
          <p className="text-xs text-muted">of {rupees(design.budget)} budget</p>
        </div>
      </div>

      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-panel-2">
        <div
          className={`h-full rounded-full ${over ? "bg-red-400" : "bg-accent"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {fallback && (
        <p className="mt-3 rounded-xl bg-panel-2 px-4 py-2 text-xs text-muted">
          {fallback}
        </p>
      )}

      <div className="mt-5 space-y-3">
        {design.slots.map((slot) => {
          const chosen = slot.picks[0];
          if (!chosen) return null;
          return (
            <article
              key={slot.id}
              className="rounded-2xl border border-line bg-panel-2 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted">
                  {slot.title} · {rupees(Math.round(slot.budgetShare * design.budget))} slot
                </p>
                {slot.why && (
                  <p className="hidden max-w-[55%] truncate text-xs text-muted sm:block">
                    {slot.why}
                  </p>
                )}
              </div>

              <div className="mt-3 flex gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={chosen.product.image}
                  alt={chosen.product.name}
                  width={112}
                  height={84}
                  className="h-21 w-28 shrink-0 rounded-xl border border-line object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="truncate font-display text-lg">
                      {chosen.product.name}
                    </h3>
                    <p className="shrink-0 font-medium text-accent">
                      {rupees(chosen.product.price)}
                    </p>
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {chosen.product.material} ·{" "}
                    {chosen.product.dimensions.w}cm wide
                  </p>
                  {chosen.reason && (
                    <p className="mt-1 text-xs leading-relaxed text-muted/80">
                      {chosen.reason}
                    </p>
                  )}
                  <button
                    onClick={() => onPlace(chosen.product)}
                    disabled={busySku === chosen.product.sku}
                    className="mt-2.5 rounded-full border border-accent/50 bg-accent-soft px-4 py-1.5 text-xs font-medium text-accent transition hover:bg-accent hover:text-background disabled:opacity-50"
                  >
                    Place in my room →
                  </button>
                </div>
              </div>

              {slot.picks.length > 1 && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="text-[10px] uppercase tracking-[0.14em] text-muted">
                    Alternatives
                  </span>
                  {slot.picks.slice(1).map((alt) => (
                    <button
                      key={alt.product.sku}
                      onClick={() => onSwap(slot.id, alt)}
                      className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs text-muted transition hover:border-accent hover:text-foreground"
                      title={alt.reason}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={alt.product.image}
                        alt=""
                        className="h-4 w-5 rounded-sm object-cover"
                      />
                      {alt.product.name.split(" ").slice(0, 2).join(" ")} ·{" "}
                      {rupees(alt.product.price)}
                    </button>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
