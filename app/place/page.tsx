import Link from "next/link";
import ProductPlacer from "@/components/product-placer";

export const metadata = {
  title: "Place a product — Stanza",
  description: "Drag your own product into a room photo. Free, no AI render.",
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
            <p className="mt-1 text-[11px] tracking-wide text-muted">place your product — free</p>
          </div>
        </div>
        <Link
          href="/"
          className="rounded-full border border-line px-4 py-1.5 text-xs text-muted transition hover:text-foreground"
        >
          Back to rooms
        </Link>
      </header>

      <main className="mt-8">
        <div className="mb-5 max-w-xl">
          <h1 className="font-display text-3xl">See it in your space</h1>
          <p className="mt-2 text-sm text-muted">
            Upload a photo, drag the lamp to the spot you like, scroll to resize, then download.
            Runs entirely in your browser — no image is sent anywhere.
          </p>
        </div>
        <ProductPlacer />
      </main>
    </div>
  );
}
