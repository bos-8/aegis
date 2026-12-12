import "server-only";
import {getSession} from "./auth/session.ts";
import {getIdentityDirectory} from "./auth/directory.ts";
import {chatFirstName} from "../lib/chat-personalization.ts";

/** Request-scoped lookup of the authenticated user's own first name only. */
export async function readChatFirstName(ownerUuid: string): Promise<string | null> {
  const session = await getSession();
  if (!session || session.user.id !== ownerUuid) return null;
  try {
    const profile = await getIdentityDirectory().byUuid(session.user.keycloakUuid);
    return chatFirstName(profile?.firstName);
  } catch { return null; }
}
