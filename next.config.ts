import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  // exceljs reads uploaded .xlsx files on the server. Bundling it pulls in unzipper's
  // optional S3 helper (@aws-sdk/client-s3, not installed), so load it with Node instead.
  serverExternalPackages: ["exceljs"],
  turbopack: {
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
