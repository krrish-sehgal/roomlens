# Stanza — Technical Roadmap

Decisions and parked upgrades, so we come back with context. Last updated: 2026-12-09.

## Current scope (committed)

Single-photo pipeline. User scans/uploads one room photo → browser depth scan (Depth Anything V2, relative depth + 1.4m bottom-edge calibration) → SegFormer segmentation (floor/wall shares) → Gemini vision analysis (style, palette, open spots) → LayoutGPT-style placement → depth-aware canvas compositing (free) or Gemini image render (paid, ~₹2-3/render, needs billing). Recommendation = deterministic scorer over StanzaProduct schema.

## Parked — come back to these, in rough priority order

### 1. Metric depth (server-side)
- **Why:** our depth is relative (ratios only); scale is calibrated by assuming the photo's bottom edge is ~1.4m away. Works for standing shots, drifts otherwise.
- **Upgrade:** run a metric depth model server-side during analysis (candidates: Apple Depth Pro / Depth Pro 2, MoGe-2, UniDepth V2, Metric3D v2 — see Oct 2026 Jetson benchmark, arXiv 2610.27199). Output: real meters per pixel → exact furniture sizing.
- **When:** first time a brand complains about sizing accuracy, or when we add real rooms with awkward camera angles.
- **Cost:** needs GPU inference server or hosted API (Replicate/Fal).

### 2. SAM 2 / SAM 3 — promptable segmentation
- **Why:** SegFormer gives fixed classes ("sofa" as a concept). SAM gives pixel-perfect masks of *your* sofa on tap. SAM 3 adds text prompts ("segment all chairs"). Required for the Kreativ-style tap-to-remove UX.
- **Path:** tap coordinates → small server call (hosted SAM API or GPU box) → mask returned → mask feeds object-removal inpainting. Browser SAM is too heavy today.
- **Pairs with:** object clearing (below).

### 3. Object detection + clearing (Kreativ-style)
- **Detect:** enable SegFormer furniture classes + vision-LLM detected list (both already run; just visualize masks).
- **Clear, free fallback:** canvas patch (stretch surrounding wall/floor pixels over masked region) — works on plain walls only.
- **Clear, quality:** masked image → Gemini image edit ("remove this object, reconstruct wall/floor behind") — ~₹2-3/room, needs billing enabled on the Gemini key.
- **Keep original photo one tap away** — generative removal sometimes hallucinates.

### 4. Embedding-based visual recommendation (Phase 5)
- **Why:** tag-based matching misses vibe. CLIP/SigLIP embeddings per product image + room photo → similarity ranking.
- **Build:** batch-embed catalog (like enrichment job), embed room at scan time, blend with rule-based score.

### 5. Depth Anything 3 — panoramic digital twin (the IKEA Kreativ path)
- **Why:** DA3 (ByteDance, open-source) does camera pose + geometry from multiple views — the open-source route to Kreativ's "scan the room, remove anything" quality without proprietary tech.
- **When:** after revenue; needs multi-frame capture UX + server geometry. Not browser-ready today.

### 6. AR placement (parked — customer-dependent)
- Requires brands to have 3D product assets (glTF/USDZ). Most target brands (India D2C) have none.
- Revisit only if a customer provides 3D models; then model-viewer/WebXR on web, AR Quick Look on iOS.

## Decisions log
- 2026-12-09 (later): **browser inference abandoned** (2GB tab, slow model downloads, WASM freezes). Vision moved to warm local FastAPI service (`services/vision/server.py`, port 5055, Apple Silicon MPS): DA-V2 depth (~2s warm), SegFormer labels + SAM2 box-prompt masks (~2s warm), OpenCV Telea removal (~0.2s). Browser worker + @huggingface/transformers removed. Weights are gitignored. Run both: `python3 services/vision/server.py` and `npm run dev`.

- 2026-12-09: single-photo scope confirmed; panoramic paused by founder.
- 2026-12-09: metric depth + SAM deferred to server-side when needed; no browser attempts.
- 2026-12-09: demo = free composite always works; photoreal renders behind optional billing.
