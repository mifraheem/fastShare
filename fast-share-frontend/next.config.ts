import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dev server only: let phones on the same Wi-Fi load the app's scripts (testing on a real
  // device at http://192.168.x.x:8081). Next blocks non-localhost origins by default. No effect in production.
  allowedDevOrigins: ["192.168.1.90", "192.168.*.*"],
};

export default nextConfig;
