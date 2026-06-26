import React, { useState } from "react";
import axios from "axios";

function UploadCard({ setOutputImage }) {
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");

  const handleSubmit = async () => {
    const res = await axios.post(
      "http://localhost:5000/predict-location",
      { lat, lon }
    );

    setOutputImage(res.data.image);
  };

  return (
    <div className="card">
      <h2>Enter Location</h2>

      <input
        placeholder="Latitude"
        onChange={(e) => setLat(e.target.value)}
      />

      <input
        placeholder="Longitude"
        onChange={(e) => setLon(e.target.value)}
      />

      <button onClick={handleSubmit}>
        Run Fusion Model
      </button>
    </div>
  );
}

export default UploadCard;