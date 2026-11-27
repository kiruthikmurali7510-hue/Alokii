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
POTHOLE_MODEL = "pothole-detection-i00zy/2"
GARBAGE_MODEL = "garbage-can-overflow/1"
THRESHOLD = 0.5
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
            params={"api_key": ROBOFLOW_API_KEY},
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


def best_confidence(result):
    preds = (result or {}).get("predictions", [])
    return max((p.get("confidence", 0) for p in preds), default=0.0)


def analyze_image(image_bytes):
    import concurrent.futures

    image_b64 = base64.b64encode(image_bytes).decode("utf-8")
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        f_pothole = pool.submit(run_model_inference, POTHOLE_MODEL, image_b64)
        f_garbage = pool.submit(run_model_inference, GARBAGE_MODEL, image_b64)
        pothole_res, garbage_res = f_pothole.result(), f_garbage.result()

    if pothole_res is None and garbage_res is None:
        raise RuntimeError("Both AI models failed to respond")

    pothole_conf = best_confidence(pothole_res)
    garbage_conf = best_confidence(garbage_res)
    print(f"[Backend] pothole={pothole_conf:.3f} garbage={garbage_conf:.3f}")

    top = max(pothole_conf, garbage_conf)
    warnings = []
    if pothole_res is None:
        warnings.append("pothole model unavailable")
    if garbage_res is None:
        warnings.append("garbage model unavailable")

    if top < THRESHOLD:
        out = {"label": "unknown", "confidence": top}
    elif pothole_conf >= garbage_conf:
        out = {"label": "pothole", "confidence": pothole_conf}
    else:
        out = {"label": "garbage_overflow", "confidence": garbage_conf}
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
