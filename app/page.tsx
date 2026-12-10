"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import CaptureStage from "@/components/capture-stage";
import RecommendationCard from "@/components/recommendation-card";
import DesignPanel from "@/components/design-panel";
import RoomEditor from "@/components/room-editor";
import RoomPreview from "@/components/room-preview";
import RoomProfile from "@/components/room-profile";
import { rankProducts } from "@/lib/match";
import { analyzeObjects, analyzeScene, depthToCanvas, onObjectsUpdate, onScanProgress, removeByPrompt, removeObjects, VISION_API, type SceneScan } from "@/lib/vision-client";
import type {
  AnalyzeResponse,
  PlaceResponse,
  Placement,
  RenderResponse,
  RoomDesign,
  SlotPick,
  StanzaProduct,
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
  const [selected, setSelected] = useState<StanzaProduct | null>(null);
  const [design, setDesign] = useState<{ loading: boolean; data: RoomDesign | null; fallback?: string }>({ loading: false, data: null, fallback: undefined });
  const [budget, setBudget] = useState(75000);
  const [render, setRender] = useState<{
    loading: boolean;
    response: RenderResponse | null;
  }>({ loading: false, response: null });
  const [sceneScan, setSceneScan] = useState<SceneScan | null>(null);
  const [scanLoading, setScanLoading] = useState(false);
  const [depthUrl, setDepthUrl] = useState<string | null>(null);
  const [scanProgress, setScanProgress] = useState<string>("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [editorNote, setEditorNote] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [removePrompt, setRemovePrompt] = useState("");
  const [promptRemoving, setPromptRemoving] = useState(false);
  const [history, setHistory] = useState<{ image: string; scan: SceneScan | null }[]>([]);
  const pendingEditorOpen = useRef(false);

  useEffect(
    () =>
      onObjectsUpdate((scan) => {
        setSceneScan(scan);
        if (pendingEditorOpen.current && scan.objects.length > 0) {
          pendingEditorOpen.current = false;
          setEditorNote(null);
          setEditorOpen(true);
        }
      }),
    [],
  );

  useEffect(
    () =>
      onScanProgress((p) => {
        const label =
          p.status === "initiate" || p.status === "progress"
            ? `${p.stage === "depth" ? "Depth model" : "Segmentation model"}${
                p.file ? ` — ${p.file.split("/").pop()}` : ""
              }${typeof p.progress === "number" ? ` — ${Math.round(p.progress)}%` : ""}`
            : p.status === "done"
              ? `${p.stage === "depth" ? "Depth model" : "Segmentation model"} ready`
              : p.status === "error"
                ? `Segmentation unavailable — continuing with depth only`
                : "";
        setScanProgress(label);
      }),
    [],
  );
  const [placeMeta, setPlaceMeta] = useState<{
    reasoning: string;
    spotHint: string;
    wallAdjacency: string;
  }>({ reasoning: "", spotHint: "", wallAdjacency: "free-standing" });
  const [placement, setPlacement] = useState<Placement>({
    x: 0.5,
    y: 0.9,
    flip: false,
  });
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
    setSceneScan(null);
    setDepthUrl(null);
    setScanLoading(true);
    void analyzeScene(dataUrl)
      .then((scan) => {
        setSceneScan(scan);
        setDepthUrl(depthToCanvas(scan.depth).toDataURL("image/png"));
      })
      .catch(() => null)
      .finally(() => setScanLoading(false));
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

  const placeInRoom = async (product: StanzaProduct) => {
    if (!image) return;
    setSelected(product);
    setRender({ loading: false, response: null });
    let scan = sceneScan;
    if (!scan) {
      setScanLoading(true);
      scan = await analyzeScene(image).catch(() => null);
      if (scan) setSceneScan(scan);
      setScanLoading(false);
    }
    try {
      const res = await fetch("/api/place", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          image,
          product,
          floorStats: scan?.floor ?? { horizonY: 0.55, nearDisparity: 0.4, nearMeters: 1.4, floorCoverage: null, wallCoverage: null, segmented: false },
        }),
      });
      const json = (await res.json()) as PlaceResponse & { error?: string };
      if (json.error || !json.placement) throw new Error(json.error);
      setPlacement(json.placement);
      setPlaceMeta({
        reasoning: json.reasoning ?? "",
        spotHint: json.spotHint ?? "",
        wallAdjacency: json.wallAdjacency ?? "free-standing",
      });
    } catch {
      setPlaceMeta({
        reasoning: "Planner unavailable — drag to position manually.",
        spotHint: "",
        wallAdjacency: "free-standing",
      });
    }
  };

  const [editorError, setEditorError] = useState<string | null>(null);

  const pushHistory = () => {
    if (!image) return;
    setHistory((h) => [...h.slice(-9), { image, scan: sceneScan }]);
  };

  const undo = () => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      setImage(prev.image);
      setSceneScan(prev.scan);
      return h.slice(0, -1);
    });
  };

  const removeSelected = async (objects: SceneScan["objects"]) => {
    if (!image || !objects.length) return;
    pushHistory();
    setRemoving(true);
    setEditorError(null);
    let current = image;
    let error: string | null = null;
    try {
      current = await removeObjects(current, objects);
      setImage(current);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    setRemoving(false);
    if (error) {
      setEditorError(error);
      return;
    }
    setEditorOpen(false);
    const scan = await analyzeScene(current).catch(() => null);
    if (scan) setSceneScan(scan);
  };

  const removeThingByPrompt = async () => {
    const thing = removePrompt.trim();
    if (!image || !thing || promptRemoving) return;
    pushHistory();
    setPromptRemoving(true);
    setEditorNote(null);
    let error: string | null = null;
    try {
      const out = await removeByPrompt(image, thing);
      setImage(out);
      setRemovePrompt("");
      const scan = await analyzeScene(out).catch(() => null);
      if (scan) setSceneScan(scan);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    setPromptRemoving(false);
    if (error) setEditorNote(`Removal failed — ${error}`);
  };

  const reset = () => {
    setStage("capture");
    setImage(null);
    setResult(null);
    setSelected(null);
    setDesign({ loading: false, data: null, fallback: undefined });
    setRender({ loading: false, response: null });
  };

  const generateDesign = async () => {
    if (!image || !result) return;
    setDesign((d) => ({ ...d, loading: true }));
    let scan = sceneScan;
    if (!scan) {
      scan = await analyzeScene(image).catch(() => null);
      if (scan) setSceneScan(scan);
    }
    try {
      const res = await fetch("/api/design", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          image,
          analysis: result.analysis,
          floorStats: scan?.floor ?? { horizonY: 0.55, nearDisparity: 0.4, nearMeters: 1.4, floorCoverage: null, wallCoverage: null, segmented: false },
          budget,
        }),
      });
      const json = (await res.json()) as {
        design?: RoomDesign;
        fallback?: string;
        error?: string;
      };
      if (!json.design) throw new Error(json.error);
      setDesign({ loading: false, data: json.design, fallback: json.fallback });
    } catch (err) {
      setDesign({
        loading: false,
        data: null,
        fallback: `design failed — ${String(err).slice(0, 80)}`,
      });
    }
  };

  const swapSlotPick = (slotId: string, pick: SlotPick) => {
    setDesign((d) => {
      if (!d.data) return d;
      const slots = d.data.slots.map((slot) =>
        slot.id === slotId
          ? {
              ...slot,
              picks: [
                pick,
                ...slot.picks.filter((p) => p.product.sku !== pick.product.sku),
              ],
            }
          : slot,
      );
      const total = slots.reduce(
        (sum, s) => sum + (s.picks[0]?.product.price ?? 0),
        0,
      );
      return { ...d, data: { ...d.data, slots, totalChosen: total } };
    });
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
            <p className="font-display text-lg leading-none">Stanza</p>
            <p className="mt-1 text-[11px] tracking-wide text-muted">
              furniture that fits your room — by Stanza
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/place"
            className="rounded-full border border-line px-4 py-1.5 text-xs text-muted transition hover:text-foreground"
          >
            Place a product
          </a>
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
              <img src={image} alt="Your room" className="mx-auto max-h-[62vh] w-auto object-contain" />
              {depthUrl && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={depthUrl}
                  alt="Depth map"
                  className="absolute bottom-3 right-3 w-24 rounded-lg border border-line/60 opacity-90 shadow-lg"
                />
              )}
              <div className="scanline" />
            </div>
            <p className="mt-3 text-sm text-accent">
              {depthUrl
                ? "Depth scan built — analyzing your room…"
                : scanProgress || "Reading the room — building the depth scan…"}
            </p>
            <div className="mt-2 space-y-2">
              <div className="shimmer h-4 w-2/3 rounded-full" />
              <div className="shimmer h-4 w-1/2 rounded-full" />
              <p className="pt-2 text-sm text-accent">{ANALYZING_LINES[lineIdx]}</p>
            </div>
          </section>
        )}

        {stage === "results" && result && image && (
          <>
            <section className="fade-up mb-8 rounded-3xl border border-line bg-panel p-5">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-56">
                  <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
                    Design my room
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    One coherent shopping list — sized to your room, split across
                    your budget.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-sm text-muted">
                  Budget ₹
                  <input
                    type="number"
                    min={5000}
                    step={5000}
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value) || 75000)}
                    className="w-32 rounded-xl border border-line bg-panel-2 px-3 py-2 text-foreground outline-none focus:border-accent"
                  />
                </label>
                <button
                  onClick={() => void generateDesign()}
                  disabled={design.loading}
                  className="rounded-full bg-accent px-6 py-2.5 font-medium text-background transition hover:brightness-110 disabled:opacity-60"
                >
                  {design.loading
                    ? "Designing…"
                    : design.data
                      ? "Regenerate design"
                      : "Generate design"}
                </button>
              </div>
            </section>

            {design.data && (
              <div className="mb-8">
                <DesignPanel
                  design={design.data}
                  fallback={design.fallback}
                  onSwap={swapSlotPick}
                  onPlace={(p) => void placeInRoom(p)}
                  busySku={selected?.sku}
                />
              </div>
            )}

            <section className="grid gap-6 lg:grid-cols-[1.05fr_1fr]">
            <div className="space-y-6">
              <div className="fade-up overflow-hidden rounded-3xl border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image} alt="Your room" className="mx-auto max-h-[50vh] w-auto object-contain" />
                <div className="border-t border-line p-3">
                  {history.length > 0 && (
                    <button
                      onClick={undo}
                      className="mb-2 rounded-full border border-line px-4 py-1.5 text-xs text-muted transition hover:border-accent hover:text-accent"
                    >
                      ↩ Undo last edit
                    </button>
                  )}
                  <div className="mb-2 flex gap-2">
                    <input
                      value={removePrompt}
                      onChange={(e) => setRemovePrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void removeThingByPrompt();
                      }}
                      placeholder="Remove what? e.g. bed"
                      className="flex-1 rounded-xl border border-line bg-panel-2 px-3 py-2 text-sm text-foreground outline-none focus:border-accent"
                    />
                    <button
                      onClick={() => void removeThingByPrompt()}
                      disabled={promptRemoving || !removePrompt.trim()}
                      className="rounded-full bg-accent px-5 py-2 text-sm font-medium text-background transition hover:brightness-110 disabled:opacity-50"
                    >
                      {promptRemoving ? "Removing…" : "Remove"}
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    onClick={async () => {
                      if (!image || clearing) return;
                      pushHistory();
                      setClearing(true);
                      try {
                        const res = await fetch(`${VISION_API}/clear-room`, {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({ image }),
                        });
                        const { maskPng } = await res.json();
                        const patched = await fetch(`${VISION_API}/remove`, {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({ image, objects: [{ maskPng }] }),
                        });
                        const { jpeg } = await patched.json();
                        setImage(jpeg);
                        const scan = await analyzeScene(jpeg).catch(() => null);
                        if (scan) setSceneScan(scan);
                      } catch {
                        setEditorNote("Clear room failed — try again.");
                      } finally {
                        setClearing(false);
                      }
                    }}
                    disabled={clearing}
                    className="rounded-full border border-accent/50 bg-accent-soft py-2 text-sm text-accent transition hover:bg-accent hover:text-background disabled:opacity-50"
                  >
                    {clearing ? "Clearing…" : "Clear room"}
                  </button>
                  <button
                    onClick={async () => {
                      setEditorNote(null);
                      let scan = sceneScan;
                      if (!scan) {
                        setScanLoading(true);
                        scan = await analyzeScene(image).catch(() => null);
                        if (scan) setSceneScan(scan);
                        setScanLoading(false);
                      }
                      if (!scan) {
                        setEditorNote("Room scan failed — refresh and try again.");
                        return;
                      }
                      if (scan.objects.length === 0) {
                        pendingEditorOpen.current = true;
                        setEditorNote("Detecting objects… (first run downloads the model)");
                        analyzeObjects(image);
                        return;
                      }
                      setEditorOpen(true);
                    }}
                    className="w-full rounded-full border border-line py-2 text-sm text-muted transition hover:border-accent hover:text-accent"
                  >
                    Edit room — select &amp; remove objects
                  </button>
                  </div>
                  {clearing && (
                    <p className="mt-2 text-xs text-accent">
                      Clearing movable objects — a few minutes on CPU…
                    </p>
                  )}
                  {editorNote && (
                    <p className="mt-2 text-xs text-accent">{editorNote}</p>
                  )}
                </div>
              </div>
              <RoomProfile analysis={result.analysis} scan={sceneScan} />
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
                  key={rec.product.sku}
                  rec={rec}
                  onPlace={() => void placeInRoom(rec.product)}
                  busy={render.loading && selected?.sku === rec.product.sku}
                />
              ))}
            </div>
          </section>
          </>
        )}
      </main>

      {editorOpen && sceneScan && sceneScan.objects.length > 0 && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4 backdrop-blur-sm"><div className="flex min-h-full items-center justify-center">
          <RoomEditor
            imageDataUrl={image!}
            objects={sceneScan.objects}
            busy={removing}
            error={editorError}
            onRemove={(objs) => void removeSelected(objs)}
            onClose={() => setEditorOpen(false)}
          />
        </div></div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4 backdrop-blur-sm"><div className="flex min-h-full items-center justify-center">
          <RoomPreview
            key={selected.sku}
            imageDataUrl={image!}
            product={selected}
            placement={placement}
            reasoning={placeMeta.reasoning}
            spotHint={placeMeta.spotHint}
            wallAdjacency={placeMeta.wallAdjacency}
            sceneScan={sceneScan}
            scanLoading={scanLoading}
            render={render}
            onMove={(p) => setPlacement(p)}
            onBack={() => setSelected(null)}
          />
        </div></div>
      )}
    </div>
  );
}
