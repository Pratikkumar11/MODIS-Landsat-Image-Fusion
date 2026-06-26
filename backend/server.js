const express = require("express");
const cors = require("cors");
const axios = require("axios");
const path = require("path");

const app = express();

// Middleware
app.use(cors());
app.use(express.json()); // 🔥 required to read lat/lon JSON

// 🔥 Serve output image from Flask folder
app.use("/images", express.static(path.join(__dirname, "../model")));

// 🔹 Location-based prediction route
app.post("/predict-location", async (req, res) => {
  try {
    const { lat, lon } = req.body;

    // Basic validation
    if (!lat || !lon) {
      return res.status(400).json({ error: "Latitude and Longitude required" });
    }

    // Call Flask API
    const response = await axios.post(
      "http://127.0.0.1:8000/predict-location",
      {
        lat,
        lon,
      }
    );

    // Send image URL to frontend
    res.json({
      image: "http://localhost:5000/images/output.png",
    });

  } catch (err) {
    console.error("Error:", err.message);
    res.status(500).send("Error processing location");
  }
});

// Start server
app.listen(5000, () => {
  console.log("Backend running on http://localhost:5000");
});