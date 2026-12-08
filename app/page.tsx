"use client";

import { useEffect, useMemo, useState } from "react";
import CaptureStage from "@/components/capture-stage";
import RecommendationCard from "@/components/recommendation-card";
import RoomPreview from "@/components/room-preview";
import RoomProfile from "@/components/room-profile";
import { rankProducts } from "@/lib/match";
import type {
  AnalyzeResponse,
  Recommendation,
  RenderResponse,
} from "@/lib/types";

type Stage = "capture" | "analyzing" | "results";

const ANALYZING_LINES = [
  "Reading the light…",
  "Mapping the open floor…",
  "Reading your palette…",
  "Shortlisting pieces that fit…",
];

function LensMark() {
  return (
    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-background">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="11" cy="11" r="6" />
        <path d="m20 20-4.5-4.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export default function Home() {
  const [stage, setStage] = useState<Stage>("capture");
  const [image, setImage] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [selected, setSelected] = useState<Recommendation | null>(null);
  const [render, setRender] = useState<{
    loading: boolean;
    response: RenderResponse | null;
  }>({ loading: false, response: null });
  const [lineIdx, setLineIdx] = useState(0);

  const recs = useMemo(
    () => (result ? rankProducts(result.analysis) : []),
    [result],
  );

  useEffect(() => {
    if (stage !== "analyzing") return;
    const t = setInterval(
      () => setLineIdx((i) => (i + 1) % ANALYZING_LINES.length),
      1100,
    );
    return () => clearInterval(t);
  }, [stage]);

  const analyze = async (dataUrl: string) => {
    setImage(dataUrl);
    setStage("analyzing");
    setResult(null);
    setSelected(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image: dataUrl }),
      });
      const json = (await res.json()) as AnalyzeResponse & { error?: string };
      if (json.error) throw new Error(json.error);
      setResult(json);
      setStage("results");
    } catch {
      setResult(null);
      setStage("capture");
    }
  };

  const placeInRoom = async (rec: Recommendation) => {
    if (!image) return;
    setSelected(rec);
    setRender({ loading: true, response: null });
    try {
      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          image,
          product: rec.product,
          spot: rec.placement,
        }),
      });
      setRender({ loading: false, response: (await res.json()) as RenderResponse });
    } catch {
      setRender({ loading: false, response: null });
    }
  };

  const reset = () => {
    setStage("capture");
    setImage(null);
    setResult(null);
    setSelected(null);
    setRender({ loading: false, response: null });
  };

  const providerChip = result && (
    <span
      className={`rounded-full px-3 py-1 text-xs ${
        result.provider === "demo"
          ? "bg-panel-2 text-muted"
          : "bg-accent-soft text-accent"
      }`}
    >
      {result.provider === "demo"
        ? "Demo mode — set GEMINI_API_KEY for live AI"
        : `Live AI · ${result.provider}`}
    </span>
  );

  return (
    <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-8">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <LensMark />
          <div>
            <p className="font-display text-lg leading-none">RoomLens</p>
            <p className="mt-1 text-[11px] tracking-wide text-muted">
              furniture that fits your room
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {result && providerChip}
          {stage === "results" && (
            <button
              onClick={reset}
              className="rounded-full border border-line px-4 py-1.5 text-xs text-muted transition hover:text-foreground"
            >
              Start over
            </button>
          )}
        </div>
      </header>

      <main className="mt-10">
        {stage === "capture" && (
          <section className="fade-up grid items-center gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
            <div className="max-w-xl">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-accent">
                AI room scanner · demo
              </p>
              <h1 className="mt-4 font-display text-4xl leading-tight sm:text-5xl lg:text-6xl">
                See it in <em className="text-accent">your</em> space
                <br />
                before you buy it.
              </h1>
              <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted">
                Point your camera at a room. We read its style, palette and
                light, find the open spots, and recommend pieces from the
                catalogue — then show them in your room.
              </p>
              <ul className="mt-8 grid gap-3 sm:grid-cols-3">
                {[
                  ["Reads the room", "style, palette, light, floor tone"],
                  ["Finds open spots", "where a piece would actually go"],
                  ["Shows it placed", "in your photo, before buying"],
                ].map(([t, d]) => (
                  <li
                    key={t}
                    className="rounded-2xl border border-line bg-panel px-4 py-3"
                  >
                    <p className="text-sm font-medium">{t}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">
                      {d}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <CaptureStage onImage={(d) => void analyze(d)} />
              <p className="mt-3 text-center text-xs text-muted">
                Demo build · 24-piece catalogue · no photos leave your browser
                beyond this session
              </p>
            </div>
          </section>
        )}

        {stage === "analyzing" && image && (
          <section className="fade-up mx-auto max-w-2xl">
            <div className="relative overflow-hidden rounded-3xl border border-line">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image} alt="Your room" className="w-full" />
              <div className="scanline" />
            </div>
            <div className="mt-4 space-y-2">
              <div className="shimmer h-4 w-2/3 rounded-full" />
              <div className="shimmer h-4 w-1/2 rounded-full" />
              <p className="pt-2 text-sm text-accent">{ANALYZING_LINES[lineIdx]}</p>
            </div>
          </section>
        )}

        {stage === "results" && result && image && (
          <section className="grid gap-6 lg:grid-cols-[1.05fr_1fr]">
            <div className="space-y-6">
              <div className="fade-up overflow-hidden rounded-3xl border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image} alt="Your room" className="w-full" />
              </div>
              <RoomProfile analysis={result.analysis} />
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
                Picked for your room
                <span className="h-px flex-1 bg-line" />
              </div>
              {result.fallback && (
                <p className="rounded-xl bg-panel-2 px-4 py-2 text-xs text-muted">
                  {result.fallback}
                </p>
              )}
              {recs.map((rec) => (
                <RecommendationCard
                  key={rec.product.id}
                  rec={rec}
                  onPlace={() => void placeInRoom(rec)}
                  busy={render.loading && selected?.product.id === rec.product.id}
                />
              ))}
            </div>
          </section>
        )}
      </main>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <RoomPreview
            imageDataUrl={image!}
            product={selected.product}
            render={render}
            onBack={() => setSelected(null)}
          />
        </div>
      )}
    </div>
  );
}
