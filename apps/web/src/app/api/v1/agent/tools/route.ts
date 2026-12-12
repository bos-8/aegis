import {AGENT_TOOL_DEFINITIONS, toolRequestSchema} from "@/schemas/agent-tools";
import {getAgentActor} from "@/server/agent-auth";
import {createAgentTools} from "@/server/agent-tools";
import {readAgentJson} from "@/server/agent-http";
import {jsonNoStore} from "@/server/http";
import {getAccess} from "@/server/auth/access";
import {LOGGED_ACCESS} from "@/schemas/access";

export async function GET() {
  const access = await getAccess(LOGGED_ACCESS);
  return access.status === "allowed" ? jsonNoStore({tools: AGENT_TOOL_DEFINITIONS}) : jsonNoStore({status: "denied"}, 401);
}
export async function POST(request: Request) {
  try {
    const body = toolRequestSchema.parse(await readAgentJson(request));
    const actor = await getAgentActor(body.conversationUuid);
    if (!actor) return jsonNoStore({status: "denied"}, 401);
    return jsonNoStore(await createAgentTools(actor, request.signal).execute(body.name, body.input));
  } catch { return jsonNoStore({status: "failed"}, 400); }
}
