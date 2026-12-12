import {z} from "zod";
import {getAccess} from "@/server/auth/access";
import {getAuthConfig} from "@/server/auth/config";
import {LOGGED_ACCESS} from "@/schemas/access";
import {appendChatMessage} from "@/server/chat";
import {getDatabase} from "@/server/database";
import {inspectDocumentText} from "@/server/guardrails";
import {rewriteChatRedactions,sealChatPreview} from "@/server/chat-redaction-state";
import {ChatProviderError} from "@/server/claude-chat";
import {chatAttachmentLimit,chatDocumentTextLimit,documentPreviewSchema} from "@/schemas/chat";
import {jsonNoStore} from "@/server/http";

const active=new Set<string>();const limit=chatAttachmentLimit+4*chatDocumentTextLimit+64*1024;
export async function POST(request:Request){
 if(request.headers.get("origin")!==getAuthConfig().AUTH_BASE_URL)return jsonNoStore({status:"denied"},403);
 const access=await getAccess(LOGGED_ACCESS);if(access.status!=="allowed"||!access.context.actorUuid)return jsonNoStore({status:"denied"},401);
 const owner=access.context.actorUuid;if(active.has(owner))return jsonNoStore({status:"busy"},429);active.add(owner);
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),30000);
 const reader=request.body?.getReader();
 try{
  if(!reader||Number(request.headers.get("content-length"))>limit)throw new Error('Body limit');
  const chunks:Uint8Array[]=[];let size=0;
  const cancel=()=>{void reader.cancel();};controller.signal.addEventListener("abort",cancel,{once:true});
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw new Error('Body limit');}chunks.push(value);}}
  finally{controller.signal.removeEventListener("abort",cancel);reader.releaseLock();clearTimeout(timer);}
  if(controller.signal.aborted)throw new Error('Body deadline');
  const form=await new Response(new Uint8Array(Buffer.concat(chunks,size)),{headers:{"Content-Type":request.headers.get("content-type")??""}}).formData();
  // Multipart normalizes text newlines to CRLF. Restore the PDF's LF offsets
  // before local detection, encryption and the browser's geometry comparison.
  const parsed=z.object({uuid:z.uuid().optional(),requestUuid:z.uuidv4(),text:z.string().transform(value=>value.replace(/\r\n?/g,'\n')).pipe(z.string().min(1).max(chatDocumentTextLimit))}).parse({uuid:form.get('uuid')??undefined,requestUuid:form.get('requestUuid'),text:form.get('text')});
  const file=form.get('file');if(!(file instanceof File)||!file.size||file.size>chatAttachmentLimit||!file.name.toLowerCase().endsWith('.pdf')||/[\\/\p{Cc}]/u.test(file.name)||file.name.length>255)throw new Error('Invalid PDF');
  const bytes=new Uint8Array(await file.arrayBuffer());if(Buffer.from(bytes.subarray(0,5)).toString()!=='%PDF-')throw new Error('Invalid PDF');
  if(parsed.uuid&&!await getDatabase().chatConversation.findFirst({where:{uuid:parsed.uuid,ownerUuid:owner},select:{uuid:true}}))return jsonNoStore({status:"missing"},404);
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(260000)]);
  const checked=await inspectDocumentText(parsed.text,signal);if(signal.aborted)throw new Error('Cancelled');
  const saved=await appendChatMessage(owner,{uuid:parsed.uuid,requestUuid:parsed.requestUuid,mode:'instant',content:'',attachments:[{name:file.name,size:file.size,content:bytes}]});
  if(saved.status!=='ok')return jsonNoStore(saved,409);
  const {conversation,entry}=saved;const binding=`${owner}:${conversation.uuid}`;
  const redaction=await getDatabase().$transaction(async tx=>{
   const [row]=await tx.$queryRaw<{redaction_state:unknown}[]>`SELECT redaction_state FROM chat_conversation WHERE uuid=${conversation.uuid}::uuid AND owner_uuid=${owner}::uuid FOR UPDATE`;
   if(!row)throw new Error('Owner mismatch');
   const rewritten=rewriteChatRedactions([checked],row.redaction_state,getAuthConfig().AUTH_SECRET,binding);
   const preview=rewritten.previews.get('document')!;
   const document=documentPreviewSchema.parse({name:file.name,source:parsed.text,masks:checked.masks.map(mask=>{
    const index=checked.findings.findIndex(finding=>finding.source_start===mask.source_start&&finding.source_end===mask.source_end);
    if(mask.entity!=='SECRET'&&index<0)throw new Error('Missing local finding');
    return {entity:mask.entity,start:mask.source_start,end:mask.source_end,token:mask.entity==='SECRET'?'[SECRET_REMOVED]':preview.findings[index].token};
   })});
   const result={...preview,document};
   await tx.chatConversation.update({where:{uuid:conversation.uuid},data:{redactionState:rewritten.state}});
   await tx.chatMessage.update({where:{uuid:entry.uuid},data:{redactionPreview:sealChatPreview(result,getAuthConfig().AUTH_SECRET,`${binding}:${entry.uuid}`)}});
   return result;
  });
  return jsonNoStore({status:'ok',conversation,entry:{...entry,redaction}});
 }catch(error){return jsonNoStore({status:error instanceof ChatProviderError?error.status:'invalid'},error instanceof ChatProviderError?422:400);}
 finally{clearTimeout(timer);active.delete(owner);}
}
