import "server-only";
import {getAccess} from "./auth/access.ts";
import {getSession} from "./auth/session.ts";
import {LOGGED_ACCESS} from "../schemas/access.ts";
import type {AgentActor} from "./agent-tools.ts";

export async function getAgentActor(conversationUuid: string): Promise<AgentActor | null> {
  const [access, session] = await Promise.all([getAccess(LOGGED_ACCESS), getSession()]);
  if (access.status !== "allowed" || !access.context.actorUuid || !session || session.user.id !== access.context.actorUuid) return null;
  return {actorUuid: access.context.actorUuid, sessionUuid: session.session.id,
    conversationUuid, roleLevel: access.context.roleLevel ?? 0};
}
