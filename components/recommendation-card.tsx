import { STYLE_LABEL } from "@/lib/types";
import type { Recommendation } from "@/lib/types";

export default function RecommendationCard({
  rec,
  onPlace,
  busy,
}: {
  rec: Recommendation;
  onPlace: () => void;
  busy: boolean;
}) {
  const { product, score, reason } = rec;
  return (
    <article className="fade-up rounded-3xl border border-line bg-panel p-4 transition hover:border-accent/40">
      <div className="flex gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={product.image}
          alt={product.name}
          width={128}
          height={96}
          className="h-24 w-28 shrink-0 rounded-2xl border border-line bg-panel-2 object-cover"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="truncate font-display text-lg">{product.name}</h3>
            <p className="shrink-0 font-medium text-accent">
              {product.currency === "INR" ? "₹" : "$"}
              {product.price.toLocaleString("en-IN")}
            </p>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            {product.styleTags
              .map((t) => STYLE_LABEL[t as keyof typeof STYLE_LABEL] ?? t)
              .join(" · ")}{" "}
            · {product.material} ·{" "}
            {product.dimensions.w}×{product.dimensions.d}×{product.dimensions.h} cm
          </p>

          <div className="mt-2.5 flex items-center gap-2.5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel-2">
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${score}%` }}
              />
            </div>
            <span className="shrink-0 text-xs font-medium text-foreground">
              {score}% match
            </span>
          </div>
        </div>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-muted">{reason}</p>

      <button
        onClick={onPlace}
        disabled={busy}
        className="mt-3 w-full rounded-full border border-accent/50 bg-accent-soft py-2.5 text-sm font-medium text-accent transition hover:bg-accent hover:text-background disabled:opacity-50"
      >
        Place in my room →
      </button>
    </article>
  );
}
