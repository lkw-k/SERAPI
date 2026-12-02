import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 학교 서버 배포: 필요한 파일만 .next/standalone 에 모아 이미지 크기를 줄인다
  output: "standalone",
  poweredByHeader: false,
};

export default nextConfig;
