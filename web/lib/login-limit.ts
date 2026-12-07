// /admin 대입 공격 차단 (spec §7). next/headers 없이 테스트하려고 분리
// shortcut: 프로세스 메모리라 재시작하면 초기화, 인스턴스가 여럿이면 DB로 옮긴다
const MAX_FAILS = () => Number(process.env.ADMIN_LOGIN_MAX_FAILS) || 10;
const LOCK_MS = () => (Number(process.env.ADMIN_LOGIN_LOCK_MIN) || 15) * 60 * 1000;
let fails: number[] = [];

/** 최근 창 안의 실패가 한도 미만인지 */
export function underLimit(now = Date.now()): boolean {
  fails = fails.filter((t) => now - t < LOCK_MS());
  return fails.length < MAX_FAILS();
}

export function recordFail(now = Date.now()) {
  fails.push(now);
}
