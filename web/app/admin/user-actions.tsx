"use client";

import { useState } from "react";
import { deleteUser, setBlocked } from "./actions";

/** 학생별 표의 차단·해제·삭제 버튼. 삭제는 한 번 더 확인한다 (spec §7) */
export default function UserActions({ id, email, blocked }: { id: string; email: string; blocked: boolean }) {
  const [confirming, setConfirming] = useState(false);
  if (confirming)
    return (
      <form action={deleteUser} className="inline-confirm">
        <input type="hidden" name="id" value={id} />
        <span>키·사용 기록까지 지워지고 되돌릴 수 없습니다.</span>{" "}
        <button type="button" className="btn btn-soft btn-sm" onClick={() => setConfirming(false)}>
          취소
        </button>{" "}
        <button type="submit" className="btn btn-danger btn-sm" aria-label={`${email} 계정 삭제 확정`}>
          삭제
        </button>
      </form>
    );
  return (
    <>
      <form action={setBlocked} className="inline">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="blocked" value={String(!blocked)} />
        <button type="submit" className="btn btn-soft btn-sm" aria-label={`${email} ${blocked ? "차단 해제" : "차단"}`}>
          {blocked ? "차단 해제" : "차단"}
        </button>
      </form>{" "}
      <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={() => setConfirming(true)} aria-label={`${email} 계정 삭제`}>
        계정 삭제
      </button>
    </>
  );
}
