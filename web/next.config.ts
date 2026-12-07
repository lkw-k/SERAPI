import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 학교 서버 배포: 필요한 파일만 .next/standalone 에 모아 이미지 크기를 줄인다
  output: "standalone",
  poweredByHeader: false,
  // 배포 링크 <주소>/team-aing/serapi (spec §7). 빌드 시점 값
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || "",
  async redirects() {
    const base = process.env.NEXT_PUBLIC_BASE_PATH;
    return base ? [{ source: "/", destination: base, basePath: false, permanent: false }] : [];
  },
};

export default nextConfig;
