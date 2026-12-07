import { redirect } from "next/navigation";
import { listKeys } from "@/lib/db";
import { currentUser } from "@/lib/session";
import KeyManager from "./key-manager";

const fmt = (d: Date | null) =>
  d ? d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }) : "-";

export const metadata = { title: "API 키 · SERAPI" };

export default async function KeysPage() {
  const u = await currentUser();
  if (!u) redirect("/");
  if (u.is_blocked) redirect("/denied?reason=blocked");
  const keys = (await listKeys(u.id)).map((k) => ({
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    created: fmt(k.created_at),
    lastUsed: fmt(k.last_used_at),
    enabled: !k.disabled_at,
    recoverable: k.recoverable,
  }));
  return <KeyManager keys={keys} />;
}
