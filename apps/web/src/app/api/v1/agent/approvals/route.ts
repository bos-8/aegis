import {z} from "zod";
import {approvalDecisionSchema} from "@/schemas/agent-tools";
import {getAgentActor} from "@/server/agent-auth";
import {createAgentTools} from "@/server/agent-tools";
import {readAgentJson} from "@/server/agent-http";
import {jsonNoStore} from "@/server/http";

export async function GET(request: Request) {
  try {
    const uuid = z.uuid().parse(new URL(request.url).searchParams.get("conversationUuid"));
    const actor = await getAgentActor(uuid);
    if (!actor) return jsonNoStore({status: "denied"}, 401);
    return jsonNoStore({status: "ok", proposals: await createAgentTools(actor, request.signal).listApprovals()});
  } catch { return jsonNoStore({status: "denied"}, 403); }
}
export async function POST(request: Request) {
  try {
    const body = approvalDecisionSchema.parse(await readAgentJson(request));
    const actor = await getAgentActor(body.conversationUuid);
    if (!actor) return jsonNoStore({status: "denied"}, 401);
    return jsonNoStore(await createAgentTools(actor, request.signal).decide(body.uuid, body.decision));
  } catch { return jsonNoStore({status: "denied"}, 400); }
}
