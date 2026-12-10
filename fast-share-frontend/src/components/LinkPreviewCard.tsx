"use client";

import { useQuery } from "@tanstack/react-query";
import { getLinkPreview } from "@/api/rooms.api";
import { cn } from "@/lib/utils";

/** Title + description for the first link in a message. Text only: no images from the linked site. */
export function LinkPreviewCard({ roomCode, url, className }: { roomCode: string; url: string; className?: string }) {
  const { data } = useQuery({
    queryKey: ["link-preview", url],
    queryFn: async () => {
      const res = await getLinkPreview(roomCode, url);
      return res.ok ? res.data : null;
    },
    staleTime: Infinity,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });
  if (!data?.title) return null;

  const host = new URL(data.url).hostname.replace(/^www\./, "");
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={cn("mt-1.5 block max-w-sm rounded-xl border bg-card px-3 py-2 text-left transition-colors hover:border-foreground/30", className)}
    >
      <span className="block truncate text-xs text-muted-foreground">{data.siteName || host}</span>
      <span className="line-clamp-2 text-sm font-medium leading-snug">{data.title}</span>
      {data.description && <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{data.description}</span>}
    </a>
  );
}
