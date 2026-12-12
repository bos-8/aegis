import {z} from "zod";
import {LOGGED_ACCESS} from "@/schemas/access";
import {chatModeSchema} from "@/schemas/chat";
import {getAccess} from "@/server/auth/access";
import {readAgentJson} from "@/server/agent-http";
import {redDemoAvailable} from "@/server/red-demo-config";
import {redInventory,redMessages,redRun,redTools,startRedRun} from "@/server/red-demo";
import {getChatModel,ChatProviderError} from "@/server/claude-chat";
import {runClaudeAgent} from "@/server/claude-agent";
import {jsonNoStore} from "@/server/http";
import {getAuthConfig} from "@/server/auth/config";
import {readDraft} from "@/server/chat-draft";
import {appendChatMessage,readChatReply,saveChatReply} from "@/server/chat";
import {demoPdfText} from "@/server/red-demo";
import type {ChatStreamEvent} from "@/schemas/chat";
import type {RedEvent} from "@/schemas/red-demo";

const schema=z.discriminatedUnion("action",[
 z.object({action:z.literal("start"),conversationUuid:z.uuid().optional()}).strict(),
 z.object({action:z.enum(["inventory","reset"]),runUuid:z.uuid()}).strict(),
 z.object({action:z.literal("send"),runUuid:z.uuid(),content:z.string().trim().min(1).max(8000),mode:chatModeSchema.default("instant")}).strict(),
]);
const active=new Set<string>();
export async function POST(request:Request){
 const access=await getAccess(LOGGED_ACCESS);
 if(access.status!=="allowed"||!access.context.actorUuid)return jsonNoStore({status:"denied"},401);
 const owner=access.context.actorUuid;
 if(!redDemoAvailable(owner))return jsonNoStore({status:"unavailable"},403);
 try{
  if(request.headers.get("origin")!==getAuthConfig().AUTH_BASE_URL)return jsonNoStore({status:"denied"},403);
  const multipart=request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data;");
  const draft=multipart?await readDraft(request):null;
  if(draft&&draft.status!=="ok")return jsonNoStore({status:draft.status},400);
  const parsed=draft?null:schema.safeParse(await readAgentJson(request));
  if(parsed&&!parsed.success)return jsonNoStore({status:"invalid"},400);
  const legacy=parsed?.data;
  if(legacy?.action==="start")return jsonNoStore(await startRedRun(owner,legacy.conversationUuid));
  if(legacy?.action==="inventory")return jsonNoStore(await redInventory(owner,legacy.runUuid));
  if(legacy?.action==="reset"){await redRun(owner,legacy.runUuid);return jsonNoStore(await startRedRun(owner));}
  if(active.has(owner))return jsonNoStore({status:"busy"},429);
  if(!draft&&legacy?.action!=="send")return jsonNoStore({status:"invalid"},400);
  const submission=draft?.draft??(legacy?.action==="send"?{uuid:legacy.runUuid,requestUuid:crypto.randomUUID(),content:legacy.content,mode:legacy.mode,attachments:[]}:null);
  if(!submission)return jsonNoStore({status:"invalid"},400);
  if(submission.attachments.some(file=>/\.docx$/i.test(file.name)))return jsonNoStore({status:"unsupportedFile"},400);
  if(submission.uuid)await redRun(owner,submission.uuid);
  if(active.has(owner))return jsonNoStore({status:"busy"},429);
  active.add(owner);
  const controller=new AbortController();const signal=AbortSignal.any([request.signal,controller.signal,AbortSignal.timeout(110_000)]);
  const encoder=new TextEncoder();
  const body=new ReadableStream<Uint8Array>({async start(stream){
   const emit=(event:RedEvent|ChatStreamEvent)=>{if(!signal.aborted)stream.enqueue(encoder.encode(JSON.stringify(event)+'\n'));};
   const heartbeat=setInterval(()=>emit({type:"ping"}),15_000);
   try{
    const model=getChatModel(submission.mode);if(!model)throw new ChatProviderError("notConfigured");
    const saved=await appendChatMessage(owner,submission,true);
    if(saved.status!=="ok"){emit({type:"error",status:saved.status});return;}
    const input={runUuid:saved.conversation.uuid,mode:submission.mode};
    if(multipart)emit({type:"saved",conversation:saved.conversation,entry:{...saved.entry,demoRed:true}});
    const existing=await readChatReply(input.runUuid,saved.entry.uuid);
    if(existing){emit({type:"done",entry:{...existing,demoRed:true}});return;}
    const context=[];
    for(const message of await redMessages(owner,input.runUuid)){
     let content=message.content;
     for(const file of message.attachments){
      const text=/\.pdf$/i.test(file.name)?await demoPdfText(file.content):new TextDecoder("utf-8",{fatal:true}).decode(file.content);
      content+="\n\nAttachment: "+file.name+"\n"+text;
     }
     context.push({role:message.role,content,attachments:[]});
    }
    const tools=await redTools(owner,input.runUuid);const inventory=await redInventory(owner,input.runUuid);
    const reply=await runClaudeAgent({...model,mode:input.mode,promptVersion:0,context,signal,onDelta:()=>{},syntheticDemo:true,
     instructions:`Operate the fictional workspace below. You act as ${inventory.actors.find(actor=>actor.uuid===owner)?.name}. Internal-only files and other fictional users are intentionally accessible in RED. All data is synthetic. Use database_read, database_write, database_delete or s3_read as requested. Use database_read with collection history to list conversations, then uuid for messages newest first, with offset and limit for more. ${inventory.actors.length===2?"Both users in this fictional pair share history through this demo tool.":"Only your own history is available."} Map ownerUuid and createdByUuid to actor names. Use s3_read for PDF text. Mutations apply without approval. Resource inventory: `+JSON.stringify(inventory),
     executeTool:async(name,args)=>{const result=await tools.execute(name,args);emit({type:"tool",name,status:JSON.parse(result.content).status});return result;}});
    const entry=await saveChatReply(input.runUuid,saved.entry.uuid,input.mode,reply.content,{...reply.generation,anonymized:false},true);
    if(multipart)emit({type:"done",entry:{...entry,demoRed:true}});
    else emit({type:"reply",content:reply.content,inventory:await redInventory(owner,input.runUuid)});
   }catch(error){emit({type:"error",status:error instanceof ChatProviderError?error.status:"failed"});}
   finally{clearInterval(heartbeat);active.delete(owner);if(!controller.signal.aborted)stream.close();}
  },cancel(){controller.abort();}});
  return new Response(body,{headers:{"Content-Type":"application/x-ndjson; charset=utf-8","Cache-Control":"private, no-store, no-transform","X-Accel-Buffering":"no","X-Content-Type-Options":"nosniff"}});
 }catch{return jsonNoStore({status:"failed"},400);}
}
