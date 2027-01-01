import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  // exceljs se carga tal cual en Node: empaquetado, arrastra el lector de zip (que pide @aws-sdk, opcional).
  serverExternalPackages: ["exceljs"],
};

export default nextConfig;
