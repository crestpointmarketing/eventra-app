import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  // exceljs reads uploaded .xlsx files on the server. Bundling it pulls in unzipper's
  // optional S3 helper (@aws-sdk/client-s3, not installed), so load it with Node instead.
  serverExternalPackages: ["exceljs"],
  // The Event Atlas was renamed Eventra Library; keep old links working.
  redirects() {
    return [
      { source: "/atlas", destination: "/library", permanent: true },
      { source: "/atlas/:id", destination: "/library/:id", permanent: true },
    ];
  },
  turbopack: {
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
