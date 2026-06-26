import React, { useState, useEffect } from "react";
import axios from "axios";
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from "react-leaflet";
import L from "leaflet";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import "leaflet/dist/leaflet.css";
import "./App.css";

// Fix Leaflet's default marker icons broken by webpack asset hashing
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

const LOCATION_STAGES = [
  "Connecting to Google Earth Engine…",
  "Fetching MODIS LST satellite data…",
  "Downloading GeoTIFF from Earth Engine…",
  "Normalizing thermal pixel values…",
  "Creating 32×32 patches…",
  "Running neural fusion model…",
  "Reconstructing enhanced image…",
];

const UPLOAD_STAGES = [
  "Reading GeoTIFF bands…",
  "Normalizing pixel values…",
  "Creating 32×32 patches…",
  "Running neural fusion model…",
  "Reconstructing enhanced image…",
];

const COLORMAPS = [
  { value: "inferno", label: "Inferno" },
  { value: "viridis", label: "Viridis" },
  { value: "plasma", label: "Plasma" },
  { value: "hot",    label: "Hot"    },
  { value: "gray",   label: "Gray"   },
];

function MetricCard({ label, value, unit, fill, fillClass, hint }) {
  return (
    <div className="metric-card">
      <div className="metric-label">{label}</div>
      <div className="metric-value">
        {value}<span className="metric-unit">{unit}</span>
      </div>
      <div className="metric-bar">
        <div className={`metric-fill ${fillClass}`} style={{ width: `${Math.max(2, fill)}%` }} />
      </div>
      <div className="metric-hint">{hint}</div>
    </div>
  );
}

// Flies the map to a new position whenever mapPos changes
function MapFlyTo({ position }) {
  const map = useMap();
  useEffect(() => {
    if (position) map.flyTo(position, Math.max(map.getZoom(), 7));
  }, [position, map]);
  return null;
}

// Handles map click → calls onPick with { lat, lng }
function MapPicker({ position, onPick }) {
  useMapEvents({ click: (e) => onPick(e.latlng) });
  return position ? <Marker position={position} /> : null;
}

export default function App() {
  const [lat, setLat]           = useState("");
  const [lon, setLon]           = useState("");
  const [mapPos, setMapPos]     = useState(null);
  const [file, setFile]         = useState(null);
  const [image, setImage]       = useState("");
  const [inputImage, setInputImage] = useState("");
  const [mode, setMode]         = useState("location");
  const [loading, setLoading]   = useState(false);
  const [stageMsg, setStageMsg] = useState("");
  const [cmap, setCmap]         = useState("inferno");
  const [stats, setStats]       = useState(null);
  const [metrics, setMetrics]   = useState(null);
  const [error, setError]       = useState("");
  const [coordErr, setCoordErr] = useState("");
  const [lightbox, setLightbox] = useState("");

  // Cycle through stage messages while loading
  useEffect(() => {
    if (!loading) { setStageMsg(""); return; }
    const stages = mode === "location" ? LOCATION_STAGES : UPLOAD_STAGES;
    let i = 0;
    setStageMsg(stages[0]);
    const id = setInterval(() => {
      i = Math.min(i + 1, stages.length - 1);
      setStageMsg(stages[i]);
    }, 3200);
    return () => clearInterval(id);
  }, [loading, mode]);

  const validateCoords = () => {
    const la = parseFloat(lat);
    const lo = parseFloat(lon);
    if (!lat.trim() || !lon.trim()) return "Both latitude and longitude are required.";
    if (isNaN(la) || la < -90  || la > 90)  return "Latitude must be between −90 and 90.";
    if (isNaN(lo) || lo < -180 || lo > 180) return "Longitude must be between −180 and 180.";
    return null;
  };

  const handleMapPick = ({ lat: la, lng: lo }) => {
    setLat(la.toFixed(5));
    setLon(lo.toFixed(5));
    setMapPos([la, lo]);
    setCoordErr("");
  };

  const runLocation = async () => {
    const err = validateCoords();
    if (err) { setCoordErr(err); return; }
    try {
      setCoordErr(""); setError(""); setLoading(true);
      const ts  = Date.now();
      const res = await axios.post("http://localhost:8000/predict-location", { lat, lon, cmap });
      setInputImage(`http://localhost:8000/input.png?${ts}`);
      setImage(`http://localhost:8000/output.png?${ts}`);
      setStats(res.data.stats ?? null);
      setMetrics(res.data.stats?.metrics ?? null);
    } catch {
      setError("Failed to process coordinates. Ensure lat/lon are valid and the model server is running.");
    } finally {
      setLoading(false);
    }
  };

  const runUpload = async () => {
    try {
      setError(""); setLoading(true);
      const formData = new FormData();
      formData.append("file", file);
      formData.append("cmap", cmap);
      const ts  = Date.now();
      const res = await axios.post("http://localhost:8000/predict-upload", formData);
      setInputImage(`http://localhost:8000/input.png?${ts}`);
      setImage(`http://localhost:8000/output.png?${ts}`);
      setStats(res.data.stats ?? null);
      setMetrics(res.data.stats?.metrics ?? null);
    } catch {
      setError("Failed to process the file. Ensure it is a valid single-band GeoTIFF.");
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async () => {
    try {
      const res  = await fetch(image);
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href = url; a.download = "fusion_output.png";
      document.body.appendChild(a); a.click();
      document.body.removeChild(a); URL.revokeObjectURL(url);
    } catch { /* silently fail */ }
  };

  const switchMode = (m) => { setMode(m); setError(""); setCoordErr(""); };
  const canRun = mode === "location" ? lat && lon : !!file;

  return (
    <div className="app">

      {/* ── Lightbox ── */}
      {lightbox && (
        <div className="lightbox" onClick={() => setLightbox("")}>
          <button className="lightbox-close" onClick={() => setLightbox("")}>✕</button>
          <img src={lightbox} alt="Full size" onClick={(e) => e.stopPropagation()} />
        </div>
      )}

      {/* ── Header ── */}
      <header className="header">
        <div className="header-icon">🛰️</div>
        <div className="header-text">
          <h1>Thermal Fusion AI</h1>
          <p>MODIS → Landsat Resolution Enhancement</p>
        </div>
      </header>

      <main className="main">

        {/* ── Input Panel ── */}
        <div className="panel">
          <div className="panel-title">Input Configuration</div>

          <div className="mode-toggle">
            <button className={`mode-btn ${mode === "location" ? "active" : ""}`} onClick={() => switchMode("location")}>
              📍 Coordinates
            </button>
            <button className={`mode-btn ${mode === "upload" ? "active" : ""}`} onClick={() => switchMode("upload")}>
              📂 Upload TIFF
            </button>
          </div>

          {/* Coordinates mode */}
          {mode === "location" && (
            <>
              <div className="field-group">
                <label className="field-label">Geographic Coordinates</label>
                <div className="coord-row">
                  <input
                    className={`field-input${coordErr ? " input-error" : ""}`}
                    placeholder="Latitude (−90 to 90)"
                    value={lat}
                    onChange={(e) => { setLat(e.target.value); setCoordErr(""); }}
                  />
                  <input
                    className={`field-input${coordErr ? " input-error" : ""}`}
                    placeholder="Longitude (−180 to 180)"
                    value={lon}
                    onChange={(e) => { setLon(e.target.value); setCoordErr(""); }}
                  />
                </div>
                {coordErr && <div className="coord-error">⚠ {coordErr}</div>}
                <div className="info-row">
                  <span className="tag">MODIS LST 2023</span>
                  <span className="tag">1 km → 30 m</span>
                  <span className="tag">Google Earth Engine</span>
                </div>
              </div>

              <div className="field-group">
                <label className="field-label">Or pick on map</label>
                <div className="map-wrap">
                  <MapContainer center={[20, 78]} zoom={4} className="leaflet-map" zoomControl>
                    <TileLayer
                      url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
                      attribution='&copy; <a href="https://carto.com/">CARTO</a>'
                    />
                    <MapFlyTo position={mapPos} />
                    <MapPicker position={mapPos} onPick={handleMapPick} />
                  </MapContainer>
                </div>
              </div>
            </>
          )}

          {/* Upload mode */}
          {mode === "upload" && (
            <div className="field-group">
              <label className="field-label">GeoTIFF File</label>
              <div className="drop-zone">
                <input type="file" accept=".tif,.tiff" onChange={(e) => setFile(e.target.files[0])} />
                <div className="drop-icon">🗺️</div>
                <div className="drop-text">
                  <strong>Click to browse</strong> or drag a file here<br />
                  Accepts .tif / .tiff GeoTIFF files
                </div>
              </div>
              {file && (
                <div className="file-selected">
                  ✓ {file.name} &nbsp;·&nbsp; {(file.size / 1024).toFixed(1)} KB
                </div>
              )}
            </div>
          )}

          {/* Colormap selector */}
          <div className="field-group">
            <label className="field-label">Colormap</label>
            <div className="cmap-row">
              {COLORMAPS.map((c) => (
                <button
                  key={c.value}
                  className={`cmap-btn cmap-${c.value}${cmap === c.value ? " active" : ""}`}
                  onClick={() => setCmap(c.value)}
                  title={c.label}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          {error && <div className="error-msg">⚠ {error}</div>}

          <button className="run-btn" onClick={mode === "location" ? runLocation : runUpload} disabled={loading || !canRun}>
            {loading ? <><div className="spinner" /> Processing…</> : <>▶ Run Fusion Model</>}
          </button>
        </div>

        {/* ── Output Panel ── */}
        <div className="output-panel">
          <div className="output-header">
            <div className="output-title">Fusion Output</div>
            <div className={`output-status${image && !loading ? " ready" : loading ? " processing" : ""}`}>
              {loading ? "Processing" : image ? "Ready" : "Awaiting Input"}
            </div>
          </div>

          <div className="output-body">
            {loading ? (
              <div className="processing">
                <div className="scan-ring" />
                <p>{stageMsg}</p>
              </div>
            ) : image ? (
              <div className="compare-wrap">
                <div className="compare-grid">
                  <div className="compare-item">
                    <div className="compare-label input-label">Raw Input</div>
                    <img
                      className="compare-image clickable"
                      src={inputImage}
                      alt="Raw satellite input"
                      title="Click to enlarge"
                      onClick={() => setLightbox(inputImage)}
                    />
                  </div>
                  <div className="compare-item">
                    <div className="compare-label output-label">Fused Output</div>
                    <img
                      className="compare-image clickable"
                      src={image}
                      alt="Fused satellite output"
                      title="Click to enlarge"
                      onClick={() => setLightbox(image)}
                    />
                  </div>
                </div>

                <div className="output-meta">
                  {stats && (
                    <>
                      <span className="tag">{stats.input_shape[0]}×{stats.input_shape[1]} px</span>
                      <span className="tag">{stats.patches} patches</span>
                    </>
                  )}
                  <span className="tag">CNN Enhanced</span>
                  <span className="tag">{COLORMAPS.find((c) => c.value === cmap)?.label} colormap</span>
                </div>

                <button className="download-btn" onClick={handleDownload}>
                  ↓ Download Output
                </button>

                {metrics && (
                  <div className="metrics-panel">
                    <div className="metrics-title">Model Analysis</div>
                    <div className="metrics-grid">
                      <MetricCard
                        label="PSNR (I→O)"
                        value={metrics.psnr}
                        unit="dB"
                        fill={Math.min(100, ((metrics.psnr - 10) / 30) * 100)}
                        fillClass="fill-psnr"
                        hint="transformation magnitude"
                      />
                      <MetricCard
                        label="Sharpness Gain"
                        value={metrics.sharpness_gain}
                        unit="×"
                        fill={Math.min(100, (metrics.sharpness_gain / 6) * 100)}
                        fillClass="fill-sharp"
                        hint="output vs input detail"
                      />
                      <MetricCard
                        label="Contrast Ratio"
                        value={metrics.contrast_ratio}
                        unit="×"
                        fill={Math.min(100, (metrics.contrast_ratio / 4) * 100)}
                        fillClass="fill-contrast"
                        hint="dynamic range ratio"
                      />
                      <MetricCard
                        label="Mean Abs Error"
                        value={metrics.mae}
                        unit=""
                        fill={Math.min(100, metrics.mae * 250)}
                        fillClass="fill-mae"
                        hint="avg pixel change (0–1)"
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="output-empty">
                <div className="output-empty-icon">🌍</div>
                <p>Enter coordinates or upload a GeoTIFF to generate an enhanced thermal image.</p>
              </div>
            )}
          </div>
        </div>

      </main>
    </div>
  );
}
