import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SERAPI",
  description: "학교 서버 Gemma 모델 API 키 발급",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <main>{children}</main>
      </body>
    </html>
  );
}
