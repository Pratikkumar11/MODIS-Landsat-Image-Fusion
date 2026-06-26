from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
import tensorflow as tf
import numpy as np
import rasterio
import matplotlib.pyplot as plt
import ee
import requests
import zipfile
import io
import os

app = Flask(__name__)
CORS(app)

ee.Initialize(project="gen-lang-client-0156581704")

model_upload = tf.keras.models.load_model("fusion_model.h5", compile=False)
model_modis  = tf.keras.models.load_model("modis_landsat_model.h5", compile=False)

PATCH_SIZE   = 32
VALID_CMAPS  = {"inferno", "viridis", "plasma", "hot", "gray"}


def normalize(img):
    img = np.nan_to_num(img)
    min_val, max_val = np.min(img), np.max(img)
    if max_val - min_val < 1e-6:
        return np.zeros_like(img)
    return (img - min_val) / (max_val - min_val)


def create_patches(img):
    patches = []
    h, w = img.shape
    for i in range(0, h - PATCH_SIZE + 1, PATCH_SIZE):
        for j in range(0, w - PATCH_SIZE + 1, PATCH_SIZE):
            patch = img[i:i+PATCH_SIZE, j:j+PATCH_SIZE]
            if patch.shape == (PATCH_SIZE, PATCH_SIZE):
                patches.append(patch)
    return np.array(patches)


def reconstruct(patches, shape):
    h, w = shape
    out  = np.zeros((h, w))
    idx  = 0
    for i in range(0, h - PATCH_SIZE + 1, PATCH_SIZE):
        for j in range(0, w - PATCH_SIZE + 1, PATCH_SIZE):
            if idx < len(patches):
                out[i:i+PATCH_SIZE, j:j+PATCH_SIZE] = patches[idx]
                idx += 1
    return out


def laplacian_variance(img):
    gy, gx = np.gradient(img)
    gyy, _ = np.gradient(gy)
    _, gxx = np.gradient(gx)
    return float(np.var(gyy + gxx))


def compute_metrics(inp, out):
    mse = float(np.mean((inp - out) ** 2))
    psnr = round(20 * np.log10(1.0 / np.sqrt(mse)), 1) if mse > 1e-10 else 99.9

    sharp_in  = laplacian_variance(inp)
    sharp_out = laplacian_variance(out)
    sharpness_gain   = round(sharp_out / (sharp_in + 1e-8), 2)

    contrast_in  = float(np.std(inp))
    contrast_out = float(np.std(out))
    contrast_ratio   = round(contrast_out / (contrast_in + 1e-8), 2)

    mae = round(float(np.mean(np.abs(inp - out))), 4)

    return {
        "psnr":            psnr,
        "sharpness_gain":  sharpness_gain,
        "contrast_ratio":  contrast_ratio,
        "mae":             mae,
    }


@app.route("/output.png")
def serve_output():
    return send_file("output.png", mimetype="image/png")

@app.route("/input.png")
def serve_input():
    return send_file("input.png", mimetype="image/png")


@app.route("/predict-upload", methods=["POST"])
def predict_upload():
    try:
        cmap = request.form.get("cmap", "inferno")
        if cmap not in VALID_CMAPS:
            cmap = "inferno"

        file      = request.files["file"]
        file_path = "upload.tif"
        file.save(file_path)

        with rasterio.open(file_path) as src:
            img = src.read(1)

        input_shape = list(img.shape)
        img = normalize(img)
        img_for_metrics = img.copy()
        plt.imsave("input.png", img, cmap=cmap)

        patches     = create_patches(img)
        patch_count = len(patches)

        if patch_count == 0:
            print("⚠️ No patches → resizing fallback")
            img             = np.resize(img, (32, 32))
            img_for_metrics = img.copy()
            patches         = np.array([img])
            patch_count     = 1

        patches = np.expand_dims(patches, -1)
        preds   = model_upload.predict(patches, verbose=0)
        preds   = preds.squeeze()

        output = reconstruct(preds, img.shape)
        output = normalize(output)
        plt.imsave("output.png", output, cmap=cmap)

        return jsonify({
            "image": "output.png",
            "stats": {
                "input_shape": input_shape,
                "patches":     patch_count,
                "metrics":     compute_metrics(img_for_metrics, output),
            },
        })

    except Exception as e:
        print("UPLOAD ERROR:", str(e))
        return jsonify({"error": str(e)}), 500


def get_modis(lat, lon):
    for f in os.listdir("."):
        if f.endswith(".tif"):
            os.remove(f)

    point      = ee.Geometry.Point([lon, lat])
    collection = (
        ee.ImageCollection("MODIS/061/MOD11A1")
        .filterBounds(point)
        .filterDate("2023-01-01", "2023-12-31")
        .select("LST_Day_1km")
    )

    if collection.size().getInfo() == 0:
        raise Exception("No MODIS data available for this location")

    img = collection.sort("system:time_start", False).first()
    url = img.getDownloadURL({
        "scale": 1000,
        "region": point.buffer(5000).bounds(),
        "format": "GEO_TIFF",
    })

    r = requests.get(url)
    if r.status_code != 200:
        raise Exception("MODIS download failed")

    if r.content[:2] == b'PK':
        with zipfile.ZipFile(io.BytesIO(r.content)) as z:
            z.extractall(".")
        for f in os.listdir("."):
            if f.endswith(".tif"):
                return f
    else:
        with open("modis.tif", "wb") as f:
            f.write(r.content)
        return "modis.tif"


@app.route("/predict-location", methods=["POST"])
def predict_location():
    try:
        data = request.json
        lat  = float(data["lat"])
        lon  = float(data["lon"])
        cmap = data.get("cmap", "inferno")
        if cmap not in VALID_CMAPS:
            cmap = "inferno"

        print("📍 Location:", lat, lon)
        tif = get_modis(lat, lon)

        with rasterio.open(tif) as src:
            img = src.read(1)

        input_shape = list(img.shape)
        print("Shape:", img.shape, "Raw Min/Max:", np.min(img), np.max(img))

        img = img.astype(np.float32) * 0.02
        img = normalize(img)
        img_for_metrics = img.copy()
        plt.imsave("input.png", img, cmap=cmap)

        patches     = create_patches(img)
        patch_count = len(patches)

        if patch_count == 0:
            print("⚠️ No patches → resizing fallback")
            img             = np.resize(img, (32, 32))
            img_for_metrics = img.copy()
            patches         = np.array([img])
            patch_count     = 1

        patches = np.expand_dims(patches, -1)
        print("Model input:", patches.shape)

        preds  = model_modis.predict(patches, verbose=0)
        preds  = preds.squeeze()
        output = reconstruct(preds, img.shape)
        output = normalize(output)
        plt.imsave("output.png", output, cmap=cmap)

        return jsonify({
            "image": "output.png",
            "stats": {
                "input_shape": input_shape,
                "patches":     patch_count,
                "metrics":     compute_metrics(img_for_metrics, output),
            },
        })

    except Exception as e:
        print("🔥 LOCATION ERROR:", str(e))
        return jsonify({"error": str(e)}), 500


if __name__ == "__main__":
    app.run(port=8000, debug=True)
