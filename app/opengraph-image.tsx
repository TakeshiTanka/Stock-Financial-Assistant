import { ImageResponse } from "next/og";

export const alt = "Financial Analysis Platform";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        flexDirection: "column",
        justifyContent: "space-between",
        background: "#ffffff",
        color: "#10131a",
        padding: "70px 76px",
        fontFamily: "Arial, sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 26, fontWeight: 700 }}>
        <div
          style={{
            display: "flex",
            width: 48,
            height: 48,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 7,
            background: "#1a56db",
            color: "#ffffff",
          }}
        >
          E
        </div>
        Equity Research
      </div>
      <div style={{ display: "flex", maxWidth: 940, flexDirection: "column" }}>
        <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.05 }}>
          Financial Analysis Platform
        </div>
        <div style={{ marginTop: 24, color: "#5b6472", fontSize: 28, lineHeight: 1.4 }}>
          Canonical SEC financials, filing provenance, DCF valuation, tear sheets, and research
          presentations.
        </div>
      </div>
      <div style={{ display: "flex", borderTop: "2px solid #d9dee5", paddingTop: 20, gap: 36 }}>
        {[
          "SEC EDGAR / XBRL",
          "Missing is not zero",
          "Presentation-ready research",
        ].map((label) => (
          <div key={label} style={{ color: "#5b6472", fontSize: 18, fontWeight: 600 }}>
            {label}
          </div>
        ))}
      </div>
    </div>,
    size,
  );
}
