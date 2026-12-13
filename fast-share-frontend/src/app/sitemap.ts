import type { MetadataRoute } from "next";
import { guides, SITE_URL } from "@/content/guides";

// Rooms are temporary and noindex: only the home page and guides belong here
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE_URL, changeFrequency: "monthly", priority: 1 },
    ...guides.map((g) => ({ url: `${SITE_URL}/${g.slug}`, changeFrequency: "monthly" as const, priority: 0.8 })),
  ];
}
