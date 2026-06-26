import React from "react";

function ImageViewer({ outputImage }) {
  return (
    <div className="card">
      <h2>Output</h2>

      {outputImage ? (
        <img
          src={outputImage}
          alt="output"
          style={{
            width: "100%",
            maxWidth: "400px",
            height: "auto",
            borderRadius: "10px",
            boxShadow: "0 4px 10px rgba(0,0,0,0.1)"
          }}
        />
      ) : (
        <p>No output yet</p>
      )}
    </div>
  );
}

export default ImageViewer;