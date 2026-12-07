// 비밀번호 대입 차단 (spec §4.1, §7). next/headers 없이 테스트하려고 분리
// shortcut: 프로세스 메모리라 재시작하면 초기화, 인스턴스가 여럿이면 DB로 옮긴다
export function makeLimiter(maxEnv: string, maxDefault: number, lockEnv: string, lockDefault: number) {
  const fails = new Map<string, number[]>();
  const max = () => Number(process.env[maxEnv]) || maxDefault;
  const lockMs = () => (Number(process.env[lockEnv]) || lockDefault) * 60 * 1000;
  return {
    /** 최근 창 안의 실패가 한도 미만인지 */
    under(id: string, now = Date.now()): boolean {
      const recent = (fails.get(id) ?? []).filter((t) => now - t < lockMs());
      if (recent.length) fails.set(id, recent);
      else fails.delete(id);
      return recent.length < max();
    },
    fail(id: string, now = Date.now()) {
      fails.set(id, [...(fails.get(id) ?? []), now]);
    },
  };
}

export const adminLimit = makeLimiter("ADMIN_LOGIN_MAX_FAILS", 10, "ADMIN_LOGIN_LOCK_MIN", 15);
export const revealLimit = makeLimiter("KEY_REVEAL_MAX_FAILS", 5, "KEY_REVEAL_LOCK_MIN", 15);

// 로그아웃하면 그 전에 발급한 관리자 세션을 모두 무효로 (spec §7)
let revokedBefore = 0;
export const revokeSessions = (now = Date.now()) => void (revokedBefore = now);
export const issuedAfterRevoke = (issuedAt: number) => issuedAt > revokedBefore;
