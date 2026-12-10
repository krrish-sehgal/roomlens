import Link from "next/link";
import ProductPlacer from "@/components/product-placer";

export const metadata = {
  title: "Studio — Stanza",
  description: "Remove clutter with a prompt, then drop 3D furniture into your room photo.",
};

export default function PlacePage() {
  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-8">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-background">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="6" />
              <path d="m20 20-4.5-4.5" strokeLinecap="round" />
            </svg>
          </span>
          <div>
            <p className="font-display text-lg leading-none">Stanza</p>
            <p className="mt-1 text-[11px] tracking-wide text-muted">studio — edit &amp; place</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/admin"
            className="rounded-full border border-line px-4 py-1.5 text-xs text-muted transition hover:text-foreground"
          >
            Manage models
          </Link>
          <Link
            href="/"
            className="rounded-full border border-line px-4 py-1.5 text-xs text-muted transition hover:text-foreground"
          >
            Back
          </Link>
        </div>
      </header>

      <main className="mt-8">
        <div className="mb-5 max-w-xl">
          <h1 className="font-display text-3xl">See it in your space</h1>
          <p className="mt-2 text-sm text-muted">
            Upload a photo, remove clutter with a prompt, then drop a 3D model into the
            spot you like. Drag to move, scroll to resize, download when happy — all in
            your browser.
          </p>
        </div>
        <ProductPlacer />
      </main>
    </div>
  );
}
