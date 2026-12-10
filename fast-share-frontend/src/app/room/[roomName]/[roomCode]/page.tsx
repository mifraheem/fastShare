import type { Metadata } from "next";
import { roomPreview } from "@/server/roomPreview";

export { default } from "@/views/RoomView";

/** Room links pasted into WhatsApp / Slack / iMessage show the room, not a generic card */
export async function generateMetadata({ params }: { params: Promise<{ roomCode: string }> }): Promise<Metadata> {
  const { roomCode } = await params;
  const room = await roomPreview(roomCode).catch(() => null);
  if (!room) return { title: "FastShare room", robots: { index: false } };
  const title = room.open ? `${room.name} · join on FastShare` : `${room.name} · closed`;
  return {
    title,
    description: room.summary,
    robots: { index: false }, // private rooms never belong in search results
    openGraph: { title, description: room.summary, type: "website", siteName: "FastShare" },
    twitter: { card: "summary_large_image", title, description: room.summary },
  };
}
