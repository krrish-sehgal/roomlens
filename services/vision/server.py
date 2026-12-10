import base64
import importlib.util
import io
import os
import re
import sys
import threading
import types
from pathlib import Path

import cv2
import numpy as np
import requests
import torch
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from pydantic import BaseModel
from transformers import (
    SegformerForSemanticSegmentation,
    SegformerImageProcessor,
    pipeline,
)

from sam2.build_sam import build_sam2
from sam2.sam2_image_predictor import SAM2ImagePredictor


def _load_env_local():
    from pathlib import Path

    here = Path(__file__).resolve().parent
    for candidate in (here / ".env.local", here.parent.parent / ".env.local"):
        path = candidate.resolve()
        if not path.exists():
            continue
        for raw in path.read_text().splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key:
                os.environ.setdefault(key, value)


_load_env_local()
GEMINI_IMAGE_MODEL = os.environ.get("GEMINI_RENDER_MODEL", "gemini-3.1-flash-lite-image")
GEMINI_IMAGE_URL = (
    "https://generativelanguage.googleapis.com/v1beta/models/"
    f"{GEMINI_IMAGE_MODEL}:generateContent"
)

DEVICE = "mps" if torch.backends.mps.is_available() else "cpu"
FURNITURE_RE = re.compile(
    r"sofa|couch|chair|table|bed\b|lamp|television|tv|monitor|cabinet|shelf|bookcase|stool|ottoman|dresser|chest|drawer|plant|flower|rug|carpet|desk|bench|pillow|blanket|cushion|comforter|quilt|throw",
    re.I,
)
EXCLUDE_RE = re.compile(
    r"floor|wall|ceiling|sky|curtain|window|door|painting|wardrobe|closet", re.I
)
NEAR_METERS = 1.4
SAM3_CHECKPOINT_SIZE = 3_450_062_241
SAM3_PROMPTS = (
    "sofa",
    "chair",
    "bed",
    "table",
    "lamp",
    "floor lamp",
    "television",
    "plant",
    "pillow",
    "blanket",
    "cushion",
    "bookshelf",
    "cabinet",
    "rug",
    "clock",
    "ceiling fan",
)


app = FastAPI(title="Stanza Vision Service")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_lock = threading.Lock()
_state = {
    "depth": None,
    "seg_model": None,
    "seg_processor": None,
    "sam": None,
}


def get_dp2():
    if _state.get("dp2") is None:
        from depth_pro_2 import DepthPro2
        from depth_pro_2.network.fov import FOVEstimator
        from safetensors.torch import load_file

        model = DepthPro2.from_pretrained("apple/DepthPro2-S", precision=torch.bfloat16)
        model.fov = FOVEstimator(torch.bfloat16)
        model.fov.load_state_dict(load_file("weights/depthpro2-focal.safetensors"))
        _state["dp2"] = model.to(DEVICE).eval()
    return _state["dp2"]


def get_depth():
    if _state["depth"] is None:
        _state["depth"] = pipeline(
            "depth-estimation",
            model="depth-anything/Depth-Anything-V2-Small-hf",
            device=DEVICE,
        )
    return _state["depth"]


def get_seg():
    if _state["seg_model"] is None:
        _state["seg_processor"] = SegformerImageProcessor.from_pretrained(
            "nvidia/segformer-b3-finetuned-ade-512-512"
        )
        _state["seg_model"] = SegformerForSemanticSegmentation.from_pretrained(
            "nvidia/segformer-b3-finetuned-ade-512-512"
        ).to(DEVICE)
        _state["seg_model"].eval()
    return _state["seg_model"], _state["seg_processor"]


def get_dino():
    if _state.get("dino") is None:
        import pathlib

        import groundingdino
        from groundingdino.util.inference import load_model

        cfg = str(
            pathlib.Path(groundingdino.__file__).parent
            / "config"
            / "GroundingDINO_SwinT_OGC.py"
        )
        _state["dino"] = load_model(
            cfg, "weights/groundingdino_swint_ogc.pth", device="cpu"
        )
    return _state["dino"]


def get_sam():
    if _state["sam"] is None:
        sam = build_sam2(
            "configs/sam2/sam2_hiera_t.yaml",
            "weights/sam2_hiera_tiny.pt",
            device=DEVICE,
        )
        _state["sam"] = SAM2ImagePredictor(sam)
    return _state["sam"]


def import_sam3_image():
    importlib.import_module("torchvision")
    stubbed = []
    if importlib.util.find_spec("triton") is None:
        triton = types.ModuleType("triton")
        triton.jit = lambda fn: fn
        language = types.ModuleType("triton.language")
        language.constexpr = object
        triton.language = language
        sys.modules["triton"] = triton
        sys.modules["triton.language"] = language
        stubbed.extend(["triton", "triton.language"])
    if importlib.util.find_spec("decord") is None:
        decord = types.ModuleType("decord")
        decord.cpu = lambda *args: None
        decord.VideoReader = object
        sys.modules["decord"] = decord
        stubbed.append("decord")
    try:
        from sam3.model.decoder import TransformerDecoder
        from sam3.model.position_encoding import PositionEmbeddingSine
        from sam3.model.sam3_image_processor import Sam3Processor
        from sam3.model_builder import build_sam3_image_model
    finally:
        for name in stubbed:
            sys.modules.pop(name, None)
    return build_sam3_image_model, PositionEmbeddingSine, TransformerDecoder, Sam3Processor


def get_sam3():
    if _state.get("sam3") is None:
        checkpoint = os.environ.get("SAM3_CHECKPOINT_PATH", "weights/sam3.pt")
        if not os.path.isfile(checkpoint):
            raise RuntimeError(f"SAM 3 checkpoint not found: {checkpoint}")
        actual_size = os.path.getsize(checkpoint)
        if actual_size != SAM3_CHECKPOINT_SIZE:
            raise RuntimeError(
                f"SAM 3 checkpoint is incomplete: {checkpoint} is {actual_size} bytes; "
                f"expected {SAM3_CHECKPOINT_SIZE} bytes"
            )
        device = os.environ.get("SAM3_DEVICE", DEVICE)
        if device == "mps" and not torch.backends.mps.is_available():
            raise RuntimeError("SAM3_DEVICE=mps but MPS is unavailable")
        if device.startswith("cuda") and not torch.cuda.is_available():
            raise RuntimeError(f"SAM3_DEVICE={device} but CUDA is unavailable")

        (
            build_sam3_image_model,
            PositionEmbeddingSine,
            TransformerDecoder,
            Sam3Processor,
        ) = import_sam3_image()
        if device.startswith("cuda"):
            model = build_sam3_image_model(
                checkpoint_path=checkpoint,
                load_from_HF=False,
                device="cuda",
                enable_inst_interactivity=False,
            )
        else:
            original_init = PositionEmbeddingSine.__init__
            original_get_coords = TransformerDecoder._get_coords
            PositionEmbeddingSine.__init__ = (
                lambda self, *args, **kwargs: original_init(
                    self, *args, **{**kwargs, "precompute_resolution": None}
                )
            )
            TransformerDecoder._get_coords = staticmethod(
                lambda h, w, device: original_get_coords(
                    h, w, "cpu" if device == "cuda" else device
                )
            )
            try:
                model = build_sam3_image_model(
                    checkpoint_path=checkpoint,
                    load_from_HF=False,
                    device="cpu",
                    enable_inst_interactivity=False,
                )
            finally:
                PositionEmbeddingSine.__init__ = original_init
                TransformerDecoder._get_coords = staticmethod(original_get_coords)
            model = model.to(device).eval()
            decoder = model.transformer.decoder
            if decoder.compilable_cord_cache is not None:
                decoder.compilable_cord_cache = tuple(
                    tensor.to(device) for tensor in decoder.compilable_cord_cache
                )
        processor = Sam3Processor(
            model, device=device, confidence_threshold=0.25
        )
        _state["sam3"] = (model, processor)
    return _state["sam3"]


def get_lama():
    if _state.get("lama") is None:
        import onnxruntime as ort

        _state["lama"] = ort.InferenceSession(
            "weights/lama_fp32.onnx", providers=["CPUExecutionProvider"]
        )
    return _state["lama"]


def lama_inpaint(image: Image.Image, mask: np.ndarray) -> Image.Image:
    sess = get_lama()
    W, H = image.size
    size = 512
    img = np.array(image.resize((size, size))).astype(np.float32) / 255.0
    m = np.array(
        Image.fromarray((mask * 255).astype(np.uint8)).resize(
            (size, size), Image.Resampling.NEAREST
        )
    )
    m = (m > 127).astype(np.float32)
    img_t = torch.from_numpy(img).permute(2, 0, 1).unsqueeze(0).numpy()
    mask_t = m[None, None, :, :].astype(np.float32)
    out = sess.run(None, {"image": img_t, "mask": mask_t})[0]
    out = np.clip(out[0].transpose(1, 2, 0), 0, 255).astype(np.uint8)
    return Image.fromarray(out).resize((W, H))


def gemini_inpaint(image: Image.Image, mask: np.ndarray) -> Image.Image:
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not set")

    marked = np.array(image.convert("RGB")).copy()
    selected = mask > 0
    marked[selected] = (
        marked[selected].astype(np.float32) * 0.35
        + np.array([255, 0, 0], dtype=np.float32) * 0.65
    ).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(marked).save(buf, format="PNG")
    prompt = (
        "The red highlighted area marks the object(s) to remove. Remove the "
        "object(s) inside the marked area and reconstruct the wall and floor "
        "behind them naturally, keeping the rest of the photo unchanged. Remove "
        "all red highlighting from the final photo."
    )
    response = requests.post(
        GEMINI_IMAGE_URL,
        headers={"content-type": "application/json", "x-goog-api-key": api_key},
        json={
            "contents": [
                {
                    "parts": [
                        {"text": prompt},
                        {
                            "inlineData": {
                                "mimeType": "image/png",
                                "data": base64.b64encode(buf.getvalue()).decode(),
                            }
                        },
                    ]
                }
            ],
            "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]},
        },
        timeout=120,
    )
    if not response.ok:
        raise RuntimeError(f"Gemini API {response.status_code}: {response.text}")
    try:
        result = response.json()
    except ValueError as exc:
        raise RuntimeError(f"Gemini API returned invalid JSON: {response.text}") from exc

    for candidate in result.get("candidates", []):
        for part in candidate.get("content", {}).get("parts", []):
            inline = part.get("inlineData") or part.get("inline_data") or {}
            data = inline.get("data")
            if data:
                output = Image.open(io.BytesIO(base64.b64decode(data))).convert("RGB")
                if output.size != image.size:
                    output = output.resize(image.size, Image.Resampling.LANCZOS)
                return output
    detail = result.get("promptFeedback") or result.get("error") or result
    raise RuntimeError(f"Gemini API returned no image: {detail}")


def diffusion_inpaint(image: Image.Image, mask: np.ndarray) -> Image.Image:
    return lama_inpaint(image, mask)


def decode_data_url(data_url: str) -> Image.Image:
    _, b64 = data_url.split(",", 1)
    return Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGB")


def png_data_url(arr: np.ndarray) -> str:
    img = Image.fromarray(arr.astype(np.uint8))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def jpeg_data_url(arr_bgr: np.ndarray) -> str:
    ok, buf = cv2.imencode(".jpg", arr_bgr, [cv2.IMWRITE_JPEG_QUALITY, 90])
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode()


class ImageReq(BaseModel):
    image: str


class RemoveReq(BaseModel):
    image: str
    objects: list[dict]


class PromptRemoveReq(BaseModel):
    image: str
    prompt: str


def floor_stats(disp: np.ndarray) -> dict:
    h, w = disp.shape
    means = disp[:, int(w * 0.15) : int(w * 0.85) : 4].mean(axis=1)
    best_y, best_drop = int(h * 0.55), 0.0
    for y in range(int(h * 0.3), int(h * 0.82)):
        drop = means[y] - means[max(0, y - 4)]
        if drop > best_drop:
            best_drop, best_y = drop, y
    near = float(np.median(disp[int(h * 0.92) :, int(w * 0.2) : int(w * 0.8)]))
    return {
        "horizonY": best_y / h,
        "nearDisparity": near,
        "nearMeters": NEAR_METERS,
        "floorCoverage": None,
        "wallCoverage": None,
        "segmented": False,
    }


@app.get("/health")
def health():
    return {"device": DEVICE, "models_loaded": {k: v is not None for k, v in _state.items()}}


@app.post("/depth")
def depth(req: ImageReq):
    with _lock:
        image = decode_data_url(req.image)
        if max(image.size) > 768:
            image.thumbnail((768, 768))
        try:
            import os
            import tempfile
            from functools import partial

            from depth_pro_2 import load_rgb
            from depth_pro_2.model import to_normalized_tensor

            model = get_dp2()
            with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as f:
                image.save(f.name, quality=90)
                tmp = f.name
            try:
                rgb, f_px = load_rgb(tmp)
                transform = partial(to_normalized_tensor, device=torch.device(DEVICE))
                out = model.infer(transform(rgb), f_px=f_px)
                depth_m = out["depth"].detach().cpu().numpy().astype(np.float32)
            finally:
                os.unlink(tmp)
            disp = 1.0 / np.maximum(depth_m, 1e-3)
            mn, mx = float(disp.min()), float(disp.max())
            disp_n = (disp - mn) / max(mx - mn, 1e-6)
            h, w = disp_n.shape
            floor = floor_stats(disp_n)
            floor["nearMeters"] = float(
                np.median(depth_m[int(h * 0.92) :, int(w * 0.2) : int(w * 0.8)])
            )
            return {
                "width": w,
                "height": h,
                "depthPng": png_data_url((disp_n * 255).astype(np.uint8)),
                "floor": floor,
            }
        except Exception as e:
            import traceback

            print("DP2 depth failed:", traceback.format_exc())
        out = get_depth()(image)
        pred = out["predicted_depth"]
        if isinstance(pred, torch.Tensor):
            pred = pred.detach().cpu().numpy()
        disp = np.asarray(pred, dtype=np.float32)
        mn, mx = float(disp.min()), float(disp.max())
        disp = (disp - mn) / max(mx - mn, 1e-6)
        h, w = disp.shape
        return {
            "width": w,
            "height": h,
            "depthPng": png_data_url((disp * 255).astype(np.uint8)),
            "floor": floor_stats(disp),
        }


@app.post("/objects")
def objects(req: ImageReq):
    with _lock:
        image = decode_data_url(req.image)
        if max(image.size) > 1024:
            image.thumbnail((1024, 1024))
        W, H = image.size

        seg_model, seg_processor = get_seg()
        inputs = seg_processor(images=image, return_tensors="pt").to(DEVICE)
        with torch.no_grad():
            logits = seg_model(**inputs).logits
        ids = logits.argmax(dim=1)[0].detach().cpu().numpy().astype(np.int32)
        labels = seg_model.config.id2label
        sh, sw = ids.shape

        floor_cov = float((ids == 3).mean())
        wall_cov = float((ids == 0).mean())

        from groundingdino.util.inference import predict as dino_predict
        from groundingdino.util.inference import load_image as dino_load_image
        import tempfile
        import os

        with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as f:
            image.save(f.name, quality=90)
            tmp = f.name
        try:
            _, image_transformed = dino_load_image(tmp)
            caption = (
                "furniture . objects . decorations . fixtures . items . "
                "sofa . armchair . chair . table . bed . lamp . floor lamp . television . "
                "plant . pillow . blanket . cushion . bookshelf . cabinet . rug . ottoman . "
                "stool . bench . desk . clock . ceiling fan ."
            )
            boxes, dlogits, phrases = dino_predict(
                model=get_dino(),
                image=image_transformed,
                caption=caption,
                box_threshold=0.25,
                text_threshold=0.2,
                device="cpu",
            )
        finally:
            os.unlink(tmp)
        order = np.argsort([-float(l) for l in dlogits])[:15]
        candidates = []
        for i in order:
            cx, cy, bw, bh = [float(v) for v in boxes[i]]
            candidates.append((phrases[i], cx, cy, bw, bh, float(dlogits[i])))

        predictor = get_sam()
        predictor.set_image(np.array(image))

        out_objects = []
        for idx, (label, cx, cy, bw, bh, score) in enumerate(candidates):
            x0 = max(0, int((cx - bw / 2) * W))
            y0 = max(0, int((cy - bh / 2) * H))
            x1 = min(W, int((cx + bw / 2) * W))
            y1 = min(H, int((cy + bh / 2) * H))
            pcx = cx * W
            pcy = cy * H
            try:
                masks, scores, _ = predictor.predict(
                    point_coords=np.array([[pcx, pcy]]),
                    point_labels=np.array([1]),
                    multimask_output=True,
                )
                best = int(np.argmax(scores))
                mask = masks[best].astype(np.uint8)
                if mask.sum() < (x1 - x0) * (y1 - y0) * 0.1:
                    box = np.array([x0, y0, x1, y1])
                    masks, scores, _ = predictor.predict(box=box, multimask_output=True)
                    best = int(np.argmax(scores))
                    mask = masks[best].astype(np.uint8)
            except Exception:
                mask = np.zeros((H, W), dtype=np.uint8)
                mask[y0:y1, x0:x1] = 1
            out_objects.append({
                "id": idx,
                "label": label.split(";")[0].split(",")[0],
                "bbox": {
                    "x": x0 / W,
                    "y": y0 / H,
                    "w": (x1 - x0) / W,
                    "h": (y1 - y0) / H,
                },
                "maskPng": png_data_url(mask * 255),
            })

        return {
            "objects": out_objects,
            "floor": {
                "floorCoverage": floor_cov,
                "wallCoverage": wall_cov,
                "segmented": True,
            },
        }


@app.post("/objects-sam3")
def objects_sam3(req: ImageReq):
    with _lock:
        image = decode_data_url(req.image)
        if max(image.size) > 1024:
            image.thumbnail((1024, 1024))
        W, H = image.size
        try:
            _, processor = get_sam3()
            state = processor.set_image(image)
            candidates = []
            for label in SAM3_PROMPTS:
                output = processor.set_text_prompt(state=state, prompt=label)
                masks = output["masks"].detach().cpu().numpy()
                scores = output["scores"].detach().cpu().numpy()
                for mask, score in zip(masks, scores):
                    candidates.append((float(score), label, np.squeeze(mask)))
        except Exception as e:
            import traceback

            print("SAM 3 detection failed:", traceback.format_exc())
            raise HTTPException(
                status_code=503,
                detail=f"SAM 3 unavailable: {type(e).__name__}: {e}",
            ) from e

        candidates.sort(key=lambda candidate: candidate[0], reverse=True)
        out_objects = []
        for score, label, mask in candidates[:30]:
            mask = mask.astype(np.uint8)
            ys, xs = np.nonzero(mask)
            if not len(xs):
                continue
            x0, x1 = int(xs.min()), int(xs.max()) + 1
            y0, y1 = int(ys.min()), int(ys.max()) + 1
            out_objects.append({
                "id": len(out_objects),
                "label": label,
                "bbox": {
                    "x": x0 / W,
                    "y": y0 / H,
                    "w": (x1 - x0) / W,
                    "h": (y1 - y0) / H,
                },
                "maskPng": png_data_url(mask * 255),
            })
        return {"objects": out_objects}


@app.post("/remove")
def remove(req: RemoveReq):
    with _lock:
        image = decode_data_url(req.image)
        W, H = image.size
        bgr = cv2.cvtColor(np.array(image), cv2.COLOR_RGB2BGR)
        notes = []
        for obj in req.objects:
            mask_png = obj.get("maskPng", "")
            if not mask_png:
                continue
            mask_img = decode_data_url(mask_png).convert("L")
            mask = np.array(mask_img.resize((W, H), Image.Resampling.NEAREST))
            binary = (mask > 127).astype(np.uint8)
            binary = cv2.dilate(binary, np.ones((11, 11), np.uint8))
            mask_area = float(binary.mean())
            gemini_error = None
            if mask_area > 0.02:
                pil = Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
                if os.environ.get("GEMINI_API_KEY"):
                    try:
                        out = gemini_inpaint(pil, binary)
                        bgr = cv2.cvtColor(np.array(out), cv2.COLOR_RGB2BGR)
                        continue
                    except Exception as exc:
                        gemini_error = str(exc)
                try:
                    out = diffusion_inpaint(pil, binary)
                    bgr = cv2.cvtColor(np.array(out), cv2.COLOR_RGB2BGR)
                    if gemini_error:
                        notes.append(
                            f"Gemini removal failed ({gemini_error}); used LaMa fallback."
                        )
                    continue
                except Exception as exc:
                    if gemini_error:
                        notes.append(
                            f"Gemini removal failed ({gemini_error}); LaMa also failed "
                            f"({exc}); used Telea fallback."
                        )
                    else:
                        notes.append(f"LaMa removal failed ({exc}); used Telea fallback.")
            bgr = cv2.inpaint(bgr, binary, 6, cv2.INPAINT_TELEA)
        result = {"jpeg": jpeg_data_url(bgr)}
        if notes:
            result["note"] = " ".join(notes)
        return result


STRUCTURAL_IDS = {0, 1, 2, 3, 5, 8, 14}


def gemini_remove_prompt(image: Image.Image, prompt: str) -> Image.Image:
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not set")

    buf = io.BytesIO()
    image.convert("RGB").save(buf, format="PNG")
    instruction = (
        f"Edit this photo of a room. Completely remove the {prompt} — every part "
        f"of it: legs, edges, cushion, and its shadow — and naturally reconstruct "
        f"the wall and floor behind it as if it was never there. The {prompt} may "
        f"be larger than any obvious outline; remove the whole object regardless. "
        f"Keep everything else in the photo exactly unchanged. Do not add anything new."
    )
    response = requests.post(
        GEMINI_IMAGE_URL,
        headers={"content-type": "application/json", "x-goog-api-key": api_key},
        json={
            "contents": [
                {
                    "parts": [
                        {"text": instruction},
                        {
                            "inlineData": {
                                "mimeType": "image/png",
                                "data": base64.b64encode(buf.getvalue()).decode(),
                            }
                        },
                    ]
                }
            ],
            "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]},
        },
        timeout=180,
    )
    if not response.ok:
        raise HTTPException(
            status_code=502, detail=f"Gemini API {response.status_code}: {response.text[:300]}"
        )
    try:
        result = response.json()
    except ValueError as exc:
        raise HTTPException(status_code=502, detail=f"Gemini invalid JSON: {response.text[:300]}") from exc

    for candidate in result.get("candidates", []):
        for part in candidate.get("content", {}).get("parts", []):
            inline = part.get("inlineData") or part.get("inline_data") or {}
            data = inline.get("data")
            if data:
                output = Image.open(io.BytesIO(base64.b64decode(data))).convert("RGB")
                if output.size != image.size:
                    output = output.resize(image.size, Image.Resampling.LANCZOS)
                return output
    detail = result.get("promptFeedback") or result.get("error") or result
    raise HTTPException(status_code=502, detail=f"Gemini returned no image: {detail}")


@app.post("/remove-prompt")
def remove_prompt(req: PromptRemoveReq):
    with _lock:
        image = decode_data_url(req.image)
        out = gemini_remove_prompt(image, req.prompt.strip())
        return {"jpeg": jpeg_data_url(cv2.cvtColor(np.array(out), cv2.COLOR_RGB2BGR))}


@app.post("/clear-room")
def clear_room(req: ImageReq):
    with _lock:
        image = decode_data_url(req.image)
        if max(image.size) > 1024:
            image.thumbnail((1024, 1024))
        W, H = image.size

        seg_model, seg_processor = get_seg()
        inputs = seg_processor(images=image, return_tensors="pt").to(DEVICE)
        with torch.no_grad():
            logits = seg_model(**inputs).logits
        ids = logits.argmax(dim=1)[0].detach().cpu().numpy().astype(np.int32)
        sh, sw = ids.shape

        structural = np.isin(ids, list(STRUCTURAL_IDS))
        movable = (~structural).astype(np.uint8)
        n, _, stats, _ = cv2.connectedComponentsWithStats(movable, 8)
        count = 0
        union = np.zeros((sh, sw), dtype=np.uint8)
        for i in range(1, n):
            x, y, bw, bh, area = stats[i]
            if area < 150 or bw < 8 or bh < 8:
                continue
            if area / (bw * bh) < 0.2:
                continue
            union[y : y + bh, x : x + bw] = 1
            count += 1
        union = cv2.dilate(union, np.ones((3, 3), np.uint8))
        full = np.array(
            Image.fromarray(union * 255).resize((W, H), Image.Resampling.NEAREST)
        )
        return {
            "maskPng": png_data_url((full > 127).astype(np.uint8) * 255),
            "movableRegions": count,
            "floorCoverage": float((ids == 3).mean()),
            "wallCoverage": float((ids == 0).mean()),
        }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=5055, log_level="info")
