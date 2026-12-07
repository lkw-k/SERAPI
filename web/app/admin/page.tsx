import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { sql } from "@/lib/db";
import { adminEnabled, isAdmin } from "@/lib/admin";
import { Lock } from "../_ui/icons";
import { login, logout } from "./actions";
import UserActions from "./user-actions";

export const metadata = { title: "관리자 · SERAPI" };

const PERIODS = [1, 7, 30, 90];
const n = (v: number) => v.toLocaleString("ko-KR");
const time = (d: Date | null) =>
  d ? d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }) : "-";

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  await connection(); // 환경변수를 요청 시점에 읽도록 정적 빌드를 막는다
  if (!adminEnabled()) notFound(); // ADMIN_PASSWORD가 없으면 페이지 자체를 숨긴다
  const sp = await searchParams;
  if (!(await isAdmin())) return <LoginForm failed={sp.error === "1"} />;

  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 7;
  // 오늘 포함 최근 days일, 날짜 기준 Asia/Seoul (spec §6과 같은 기준)
  const since = sql`((now() AT TIME ZONE 'Asia/Seoul')::date - ${days - 1}::int)::timestamp AT TIME ZONE 'Asia/Seoul'`;
  const tokens = sql`coalesce(sum(coalesce(l.prompt_tokens, 0) + coalesce(l.completion_tokens, 0)), 0)::int`;

  const [[total], daily, byUser, byKey, recent] = await Promise.all([
    sql<{ requests: number; prompt: number; completion: number; errors: number; users: number }[]>`
      SELECT count(*)::int AS requests,
             coalesce(sum(l.prompt_tokens), 0)::int AS prompt,
             coalesce(sum(l.completion_tokens), 0)::int AS completion,
             (count(*) FILTER (WHERE l.status >= 400))::int AS errors,
             count(DISTINCT l.user_id)::int AS users
      FROM usage_logs l WHERE l.ts >= ${since}`,
    sql<{ date: string; requests: number; prompt: number; completion: number; errors: number }[]>`
      SELECT d::date::text AS date, count(l.id)::int AS requests,
             coalesce(sum(l.prompt_tokens), 0)::int AS prompt,
             coalesce(sum(l.completion_tokens), 0)::int AS completion,
             (count(l.id) FILTER (WHERE l.status >= 400))::int AS errors
      FROM generate_series((now() AT TIME ZONE 'Asia/Seoul')::date - ${days - 1}::int,
                           (now() AT TIME ZONE 'Asia/Seoul')::date, interval '1 day') d
      LEFT JOIN usage_logs l ON (l.ts AT TIME ZONE 'Asia/Seoul')::date = d::date
      GROUP BY d ORDER BY d DESC`,
    sql<{ id: string; email: string; blocked: boolean; keys: number; requests: number; tokens: number }[]>`
      SELECT u.id::text, u.email, u.is_blocked AS blocked,
             (SELECT count(*) FROM api_keys k WHERE k.user_id = u.id AND k.revoked_at IS NULL)::int AS keys,
             count(l.id)::int AS requests, ${tokens} AS tokens
      FROM users u LEFT JOIN usage_logs l ON l.user_id = u.id AND l.ts >= ${since}
      GROUP BY u.id ORDER BY tokens DESC, u.email LIMIT 200`,
    sql<{ id: string; prefix: string; name: string; email: string; revoked: boolean; disabled: boolean; last_used_at: Date | null; requests: number; tokens: number }[]>`
      SELECT k.id::text, k.prefix, k.name, u.email, k.revoked_at IS NOT NULL AS revoked, k.disabled_at IS NOT NULL AS disabled, k.last_used_at,
             count(l.id)::int AS requests, ${tokens} AS tokens
      FROM api_keys k JOIN users u ON u.id = k.user_id
      LEFT JOIN usage_logs l ON l.key_id = k.id AND l.ts >= ${since}
      GROUP BY k.id, u.email ORDER BY tokens DESC, k.created_at DESC LIMIT 200`,
    sql<{ id: string; ts: Date; email: string; prefix: string; model: string | null; status: number; prompt_tokens: number | null; completion_tokens: number | null; latency_ms: number }[]>`
      SELECT l.id::text, l.ts, u.email, k.prefix, l.model, l.status,
             l.prompt_tokens, l.completion_tokens, l.latency_ms
      FROM usage_logs l JOIN api_keys k ON k.id = l.key_id JOIN users u ON u.id = l.user_id
      ORDER BY l.id DESC LIMIT 50`,
  ]);

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1>사용량</h1>
          <p>관리자 · 날짜 기준 한국 시간</p>
        </div>
        <nav aria-label="기간" className="periods">
          {PERIODS.map((p) => (
            <Link key={p} href={`/admin?days=${p}`} aria-current={p === days ? "page" : undefined}>
              {p === 1 ? "오늘" : `${p}일`}
            </Link>
          ))}
        </nav>
        <form action={logout}>
          <button type="submit" className="btn btn-soft">
            관리자 로그아웃
          </button>
        </form>
      </header>

      <dl className="stats stagger">
        <div>
          <dt>요청</dt>
          <dd>{n(total.requests)}</dd>
        </div>
        <div>
          <dt>입력 토큰</dt>
          <dd>{n(total.prompt)}</dd>
        </div>
        <div>
          <dt>출력 토큰</dt>
          <dd>{n(total.completion)}</dd>
        </div>
        <div>
          <dt>오류</dt>
          <dd>{n(total.errors)}</dd>
        </div>
        <div>
          <dt>사용한 학생</dt>
          <dd>{n(total.users)}</dd>
        </div>
      </dl>

      <section className="card">
        <div className="card-head">
          <h2>일별</h2>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>날짜</th>
                <th className="num">요청</th>
                <th className="num">입력 토큰</th>
                <th className="num">출력 토큰</th>
                <th className="num">오류</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.date}>
                  <td>{d.date}</td>
                  <td className="num">{n(d.requests)}</td>
                  <td className="num">{n(d.prompt)}</td>
                  <td className="num">{n(d.completion)}</td>
                  <td className="num">{n(d.errors)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>학생별</h2>
        </div>
        {byUser.length === 0 ? (
          <p className="empty">아직 로그인한 학생이 없습니다.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>이메일</th>
                  <th className="num">활성 키</th>
                  <th className="num">요청</th>
                  <th className="num">토큰</th>
                  <th className="end">관리</th>
                </tr>
              </thead>
              <tbody>
                {byUser.map((u) => (
                  <tr key={u.email}>
                    <td>
                      {u.email} {u.blocked && <span className="tag bad">차단됨</span>}
                    </td>
                    <td className="num">{u.keys}</td>
                    <td className="num">{n(u.requests)}</td>
                    <td className="num">{n(u.tokens)}</td>
                    <td className="end nowrap">
                      <UserActions id={u.id} email={u.email} blocked={u.blocked} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>키별</h2>
        </div>
        {byKey.length === 0 ? (
          <p className="empty">아직 발급된 키가 없습니다.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>키</th>
                  <th>이름</th>
                  <th>주인</th>
                  <th>마지막 사용</th>
                  <th className="num">요청</th>
                  <th className="num">토큰</th>
                </tr>
              </thead>
              <tbody>
                {byKey.map((k) => (
                  <tr key={k.id}>
                    <td>
                      <code>{k.prefix}…</code> {k.revoked && <span className="tag">폐기됨</span>}
                      {!k.revoked && k.disabled && <span className="tag">꺼짐</span>}
                    </td>
                    <td>{k.name}</td>
                    <td>{k.email}</td>
                    <td>{time(k.last_used_at)}</td>
                    <td className="num">{n(k.requests)}</td>
                    <td className="num">{n(k.tokens)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>최근 요청 50개</h2>
        </div>
        {recent.length === 0 ? (
          <p className="empty">아직 API 요청이 없습니다.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>시각</th>
                  <th>학생</th>
                  <th>키</th>
                  <th className="num">상태</th>
                  <th className="num">입력</th>
                  <th className="num">출력</th>
                  <th className="num">지연</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.id}>
                    <td>{time(r.ts)}</td>
                    <td>{r.email}</td>
                    <td>
                      <code>{r.prefix}…</code>
                    </td>
                    <td className="num">
                      <span className={r.status >= 400 ? "tag bad" : "tag ok"}>{r.status}</span>
                    </td>
                    <td className="num">{r.prompt_tokens ?? "-"}</td>
                    <td className="num">{r.completion_tokens ?? "-"}</td>
                    <td className="num">{(r.latency_ms / 1000).toFixed(1)}초</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

function LoginForm({ failed }: { failed: boolean }) {
  return (
    <main className="auth">
      <div className="orb a" />
      <div className="orb b" />
      <div className="auth-card">
        <div className="auth-icon">
          <Lock size={24} />
        </div>
        <h1>관리자</h1>
        <p>사용량 대시보드에 들어가려면 비밀번호를 입력하세요.</p>
        <form action={login}>
          <div className="field">
            <label htmlFor="password">비밀번호</label>
            <input
              id="password"
              name="password"
              type="password"
              className="input"
              autoComplete="current-password"
              required
              autoFocus
            />
          </div>
          {failed && (
            <p role="alert" className="error">
              비밀번호가 맞지 않습니다.
            </p>
          )}
          <button type="submit" className="btn btn-primary btn-lg">
            들어가기
          </button>
        </form>
      </div>
    </main>
  );
}
