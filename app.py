import base64
import os
import time

import requests
from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS

load_dotenv()

app = Flask(__name__)

# Reject oversized uploads early (10 MB).
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024

# Only the real site(s) may call this API from a browser. The mobile app does not
# send an Origin header, so it is not affected. Add more with ALLOWED_ORIGINS=a,b
_default_origins = [
    "https://tidycity.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
_extra = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]
CORS(app, origins=_default_origins + _extra)

ROBOFLOW_API_KEY = os.getenv("ROBOFLOW_API_KEY")
GEOAPIFY_API_KEYS = [k.strip() for k in os.getenv("GEOAPIFY_API_KEYS", "").split(",") if k.strip()]
ROBOFLOW_URL = "https://serverless.roboflow.com"

# -----------------------------------------------------------------------------
# AI MODELS (chosen 2026-11-29 on a 91-photo test set: 20 potholes, 36 garbage
# piles / overflowing bins, 35 photos with nothing to report incl. clean roads,
# clean bins, manholes, puddles, blank images).
#   Old setup on that set: 26 of 36 garbage photos labelled "pothole",
#                          26 of 35 "nothing" photos flagged.
#   This setup:            0 wrong labels on potholes/garbage (unsure ones go to
#                          admin review), 2 of 35 "nothing" photos flagged.
# Only the listed classes count; every other class a model knows is ignored
# (e.g. "trashcan", "Sewer Cover", "Drain Hole").
# Cost on Roboflow's free tier: 4 model calls per photo, ~0.000135 credits each
# -> roughly 18,000 reports a month on the free 10 credits.
# -----------------------------------------------------------------------------
POTHOLE_MODELS = [
    ("pothole-detection-bqu6s-dwjbo/1", {"pothole"}),   # Roboflow 3.0, 2,475 imgs, mAP 91.4
    ("pothole-detection-bqu6s/7", {"pothole"}),          # Indian roads, 3,813 imgs, mAP 92.8
]
GARBAGE_MODELS = [
    ("garbage_detection-wvzwv-h88lf/1", {"garbage"}),    # garbage piles, 4,208 imgs, mAP 88.0
    ("trashcan-otnwa/2", {"overflow"}),                  # overflowing bins, 1,447 imgs, mAP 77.7
]
POTHOLE_MIN = 0.60   # pothole if EITHER pothole model is at least this sure
GARBAGE_MIN = 0.50   # garbage if EITHER garbage model is at least this sure
# Both fire, or neither does -> label "unknown" -> the app sends it to admin review.
MODEL_QUERY_CONFIDENCE = 0.10  # ask Roboflow for weak detections too, so scores are visible

ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"}


# -----------------------------------------------------------------------------
# HEALTH
# -----------------------------------------------------------------------------
@app.route("/", methods=["GET"])
@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status": "ok",
        "roboflow_ready": bool(ROBOFLOW_API_KEY),
        "geoapify_ready": bool(GEOAPIFY_API_KEYS),
    })


# -----------------------------------------------------------------------------
# ROBOFLOW
# -----------------------------------------------------------------------------
def run_model_inference(model_id, image_b64):
    """Return the Roboflow JSON, or None if the call failed (never silently 0)."""
    if not ROBOFLOW_API_KEY:
        print("[Backend] ROBOFLOW_API_KEY is not set")
        return None
    try:
        resp = requests.post(
            f"{ROBOFLOW_URL}/{model_id}",
            params={"api_key": ROBOFLOW_API_KEY, "confidence": MODEL_QUERY_CONFIDENCE},
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            data=image_b64,
            timeout=30,
        )
        if resp.status_code != 200:
            print(f"[Backend] Roboflow {model_id} returned {resp.status_code}")
            return None
        return resp.json()
    except Exception as exc:  # network error, timeout, bad JSON
        print(f"[Backend] Error calling model {model_id}: {exc}")
        return None


def class_score(result, wanted):
    """Highest confidence among predictions whose class is one we want."""
    preds = (result or {}).get("predictions", [])
    return max(
        (float(p.get("confidence", 0)) for p in preds
         if str(p.get("class", "")).strip().lower() in wanted),
        default=0.0,
    )


def is_blank_image(image_bytes):
    """True for nearly uniform pictures (lens covered, black/grey frame)."""
    try:
        from io import BytesIO
        from PIL import Image, ImageStat
        img = Image.open(BytesIO(image_bytes)).convert("L")
        img.thumbnail((64, 64))
        return ImageStat.Stat(img).stddev[0] < 6
    except Exception:
        return False  # unreadable here -> let the models decide


def analyze_image(image_bytes):
    import concurrent.futures

    if is_blank_image(image_bytes):
        return {"label": "unknown", "confidence": 0.0, "reason": "blank_image",
                "scores": {"pothole": 0.0, "garbage": 0.0}, "models": {}}

    image_b64 = base64.b64encode(image_bytes).decode("utf-8")
    all_models = POTHOLE_MODELS + GARBAGE_MODELS
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(all_models)) as pool:
        futures = {mid: pool.submit(run_model_inference, mid, image_b64) for mid, _ in all_models}
        results = {mid: f.result() for mid, f in futures.items()}

    models, warnings = {}, []
    for mid, wanted in all_models:
        res = results[mid]
        if res is None:
            warnings.append(f"{mid} unavailable")
            models[mid] = None
        else:
            models[mid] = round(class_score(res, wanted), 4)

    def group_score(group):
        vals = [models[mid] for mid, _ in group if models[mid] is not None]
        return (max(vals) if vals else 0.0), bool(vals)

    pothole, pothole_ok = group_score(POTHOLE_MODELS)
    garbage, garbage_ok = group_score(GARBAGE_MODELS)
    if not pothole_ok and not garbage_ok:
        raise RuntimeError("All AI models failed to respond")
    print(f"[Backend] pothole={pothole:.3f} garbage={garbage:.3f} models={models}")

    is_pothole = pothole >= POTHOLE_MIN
    is_garbage = garbage >= GARBAGE_MIN
    if is_pothole and not is_garbage:
        out = {"label": "pothole", "confidence": pothole, "reason": "pothole"}
    elif is_garbage and not is_pothole:
        out = {"label": "garbage_overflow", "confidence": garbage, "reason": "garbage"}
    elif is_pothole and is_garbage:
        out = {"label": "unknown", "confidence": max(pothole, garbage), "reason": "both_detected"}
    else:
        out = {"label": "unknown", "confidence": max(pothole, garbage), "reason": "nothing_detected"}
    out["scores"] = {"pothole": pothole, "garbage": garbage}
    out["models"] = models
    if warnings:
        out["warnings"] = warnings
    return out


@app.route("/analyze-image", methods=["POST"])
def analyze_image_endpoint():
    file = request.files.get("image")
    if file is None or file.filename == "":
        return jsonify({"error": "No image file provided"}), 400
    if file.mimetype not in ALLOWED_MIME:
        return jsonify({"error": f"Unsupported file type: {file.mimetype}"}), 415

    image_bytes = file.read()  # kept in memory; nothing is written to disk
    if not image_bytes:
        return jsonify({"error": "Empty image"}), 400
    try:
        return jsonify(analyze_image(image_bytes))
    except Exception as exc:
        print(f"[Backend] analyze failed: {exc}")
        return jsonify({"error": "AI analysis failed"}), 502


# -----------------------------------------------------------------------------
# GEOAPIFY PROXY (keeps the API key on the server, out of the browser bundle)
# -----------------------------------------------------------------------------
NEARBY_CATEGORIES = {"hospital": "healthcare", "police": "service.police", "shop": "catering"}
_nearby_cache = {}
_CACHE_TTL = 6 * 3600


def fetch_category(lat, lng, category):
    """Return a list of features, or None if every key failed."""
    for key in GEOAPIFY_API_KEYS:
        try:
            resp = requests.get(
                "https://api.geoapify.com/v2/places",
                params={
                    "categories": category,
                    "filter": f"circle:{lng},{lat},2000",
                    "limit": 50,
                    "apiKey": key,
                },
                timeout=10,
            )
            if resp.status_code in (402, 403, 429):
                continue  # quota/forbidden -> try next key
            if resp.status_code != 200:
                return None
            return resp.json().get("features", [])
        except Exception as exc:
            print(f"[Backend] Geoapify {category} failed: {exc}")
    return None


@app.route("/nearby", methods=["GET"])
def nearby():
    try:
        lat = float(request.args["lat"])
        lng = float(request.args["lng"])
    except (KeyError, ValueError):
        return jsonify({"error": "lat and lng are required numbers"}), 400
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return jsonify({"error": "lat/lng out of range"}), 400
    if not GEOAPIFY_API_KEYS:
        return jsonify({"error": "Nearby search is not configured"}), 503

    cache_key = (round(lat, 3), round(lng, 3))
    hit = _nearby_cache.get(cache_key)
    if hit and time.time() - hit[0] < _CACHE_TTL:
        return jsonify(hit[1])

    counts, failed = {}, False
    for name, category in NEARBY_CATEGORIES.items():
        feats = fetch_category(lat, lng, category)
        if feats is None:
            failed = True
            counts[name] = 0
        else:
            counts[name] = len(feats)

    if failed:
        # Do not cache or claim "nothing nearby" when a lookup failed.
        return jsonify({"error": "Nearby lookup failed", "partial": counts}), 502

    result = {
        "hospitalCount": counts["hospital"],
        "policeCount": counts["police"],
        "shopCount": counts["shop"],
    }
    _nearby_cache[cache_key] = (time.time(), result)
    return jsonify(result)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", 5000)), debug=os.getenv("FLASK_DEBUG") == "1")
