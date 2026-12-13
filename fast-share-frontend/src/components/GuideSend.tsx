"use client";

import { useRouter } from "next/navigation";
import { QuickSend } from "@/components/QuickSend";

// The home page's drop zone, on a guide page. "Start a chat room" hands off to the home page's dialog.
export function GuideSend() {
  const router = useRouter();
  return <QuickSend onStartChat={() => router.push("/?chat=1")} incoming={null} />;
}
