import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { BASE_URL, MODEL } from "@/lib/snippets";
import Chat from "./chat";

export const metadata = { title: "채팅 · SERAPI" };

export default async function ChatPage() {
  const u = await currentUser();
  if (!u) redirect("/");
  if (u.is_blocked) redirect("/denied?reason=blocked");
  return <Chat baseUrl={BASE_URL} model={MODEL} />;
}
