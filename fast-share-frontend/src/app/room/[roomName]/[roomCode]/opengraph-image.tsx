import { ImageResponse } from "next/og";
import { roomPreview } from "@/server/roomPreview";

export const alt = "A FastShare room";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Share card: room name, its code as tiles, and what's inside. Drawn on request, no assets. */
export default async function Image({ params }: { params: Promise<{ roomCode: string }> }) {
  const { roomCode } = await params;
  const room = await roomPreview(roomCode).catch(() => null);
  const code = roomCode.toUpperCase().slice(0, 6);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#F6F6F4", color: "#17181B", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 34, fontWeight: 600 }}>
          <div style={{ width: 40, height: 40, borderRadius: 20, border: "6px solid #2F48D4", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: 10, height: 10, borderRadius: 5, background: "#17181B" }} />
          </div>
          FastShare
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div style={{ fontSize: 76, fontWeight: 700, letterSpacing: -2, lineHeight: 1.05 }}>{room?.name ?? "A private room"}</div>
          <div style={{ display: "flex", gap: 14 }}>
            {code.split("").map((c, i) => (
              <div key={i} style={{ width: 86, height: 104, borderRadius: 18, background: "#fff", border: "2px solid #E2E2DE", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 58, fontWeight: 600, fontFamily: "monospace" }}>
                {c}
              </div>
            ))}
          </div>
        </div>
        <div style={{ fontSize: 32, color: "#6B6D74" }}>{room ? room.summary : "Join with the code. Everything is deleted when the room closes."}</div>
      </div>
    ),
    size
  );
}
