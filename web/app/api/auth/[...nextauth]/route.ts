import { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { BASE } from "@/lib/base";

// Next는 basePath를 뗀 경로를 넘기지만 Auth.js는 AUTH_URL 경로(basePath 포함)로 액션을 찾는다 → 다시 붙여 준다
const withBase = (handler: (req: NextRequest) => Promise<Response>) => (req: NextRequest) => {
  if (!BASE || req.nextUrl.pathname.startsWith(BASE + "/")) return handler(req);
  const url = new URL(req.url);
  url.pathname = BASE + url.pathname;
  return handler(new NextRequest(url, req));
};

export const GET = withBase(handlers.GET);
export const POST = withBase(handlers.POST);
