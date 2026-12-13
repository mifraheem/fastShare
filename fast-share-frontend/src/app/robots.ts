import type { MetadataRoute } from "next";
import { SITE_URL } from "@/content/guides";

// Rooms stay crawlable so link-preview bots can read their cards; the pages themselves are noindex.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/share-target"] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
