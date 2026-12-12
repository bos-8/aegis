import { Suspense } from "react";
import { LOGGED_ACCESS } from "@/schemas/access";
import { requireAccess } from "@/server/auth/access";
import { listChats } from "@/server/chat";
import { ChatWorkspace } from "./chat-workspace";
import {readChatFirstName} from "@/server/chat-personalization";
import {redDemoAvailable} from "@/server/red-demo-config";
import {readChat} from "@/server/chat";
import {notFound} from "next/navigation";
import {z} from "zod";

export const instant = false;

type Search=Promise<Record<string,string|string[]|undefined>>;
async function PrivateChat({searchParams}:{searchParams:Search}) {
  const access = await requireAccess(LOGGED_ACCESS);
  const initial = access.actorUuid ? await listChats(access.actorUuid).catch(() => null) : null;
  const firstName = access.actorUuid ? await readChatFirstName(access.actorUuid) : null;
  const requested=(await searchParams).conversation;
  const selected=typeof requested==='string'&&z.uuid().safeParse(requested).success&&access.actorUuid?await readChat(access.actorUuid,requested):null;
  if(requested&&!selected)notFound();
  return <ChatWorkspace key={access.actorUuid} initial={initial} initialConversation={selected} firstName={firstName} redDemoAvailable={redDemoAvailable(access.actorUuid??undefined)} />;
}

export default function ChatPage({searchParams}:{searchParams:Search}) {
  return <Suspense fallback={null}><PrivateChat searchParams={searchParams}/></Suspense>;
}
