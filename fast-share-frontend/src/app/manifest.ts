import type { MetadataRoute } from "next";

/**
 * Installable app + share target: on Android (Chrome, Edge, Samsung) FastShare shows up in the
 * system share sheet. Shared files are POSTed to /share-target, caught by public/sw.js (the
 * server never sees them: Vercel caps bodies at 4.5 MB) and handed to the home page's QuickSend.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FastShare",
    short_name: "FastShare",
    description: "Drop a file, share a code. Private rooms that close themselves.",
    start_url: "/",
    display: "standalone",
    background_color: "#F6F6F4",
    theme_color: "#F6F6F4",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    share_target: {
      action: "/share-target",
      method: "POST",
      enctype: "multipart/form-data",
      params: { files: [{ name: "files", accept: ["*/*"] }] },
    },
  };
}
