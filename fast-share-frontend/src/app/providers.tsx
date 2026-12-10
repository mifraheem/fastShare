"use client";

import { useEffect, useState } from "react";
import { Toaster } from "@/components/ui/sonner";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { ensureClientUUID } from "@/lib/clientUUID";
import { DisplayNameProvider } from "@/contexts/DisplayNameContext";

export function Providers({ children }: { children: React.ReactNode }) {
  // One QueryClient per browser session (not shared across server requests)
  const [queryClient] = useState(() => new QueryClient());

  useEffect(() => {
    ensureClientUUID();
    // Share-sheet support (public/sw.js). Only Chromium has share targets; register once the page
    // has loaded so it never competes with the first paint on a slow phone.
    if (!("serviceWorker" in navigator) || !("userAgentData" in navigator)) return;
    const register = () => navigator.serviceWorker.register("/sw.js").catch(() => {});
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
        <Toaster />
        <DisplayNameProvider>{children}</DisplayNameProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
