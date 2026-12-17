"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#141519", color: "#f4f4f4", fontFamily: "Inter, system-ui, sans-serif" }}>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
          <div style={{ display: "grid", gap: 14, justifyItems: "center", maxWidth: 480 }}>
            <div style={{ width: 56, height: 56, borderRadius: 14, background: "#f47521", color: "#141519", display: "grid", placeItems: "center", fontWeight: 900 }}>
              SSA
            </div>
            <h1 style={{ margin: 0, fontSize: 28 }}>SSA hit an unexpected error</h1>
            <p style={{ margin: 0, color: "#9fa1a8" }}>{error.message || "The app could not start this view."}</p>
            <button
              type="button"
              onClick={() => reset()}
              style={{ height: 44, padding: "0 22px", borderRadius: 6, border: 0, background: "#f47521", color: "#141519", fontWeight: 800, cursor: "pointer" }}
            >
              Reload SSA
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
