/** 웹 기본 경로 (spec §7). Next가 자동으로 붙이지 않는 곳(fetch, Auth.js 리디렉션, 쿠키 경로)에 쓴다 */
export const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
