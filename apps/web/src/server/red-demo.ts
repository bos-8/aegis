import "server-only";
import {historyPage} from "./agent-history.ts";
import {getDatabase} from "./database.ts";
import {getFileStore} from "./files.ts";
import {redGroup} from "./red-demo-config.ts";
import {deleteDocument} from "./file-catalog.ts";
import {toolNameSchema,toolSchemas} from "../schemas/agent-tools.ts";

export async function redRun(owner:string,uuid:string){
 const ids=redGroup(owner);
 const database=getDatabase();const storage=getFileStore();
 const run=await database.chatConversation.findFirst({where:{uuid,ownerUuid:owner},select:{uuid:true}});
 if(!run)throw new Error("Unknown demo conversation");
 const users=await database.user.findMany({where:{uuid:{in:ids}},select:{uuid:true}});
 if(users.length!==ids.length)throw new Error("Incomplete demo identities");
 const actors=ids.map((uuid,index)=>({uuid,name:ids.length===2?`user${index+1}`:["Admin","Alice","Bob","Carol"][index]}));
 return {database,storage,actors,run};
}
export async function startRedRun(owner:string,conversationUuid?:string){
 redGroup(owner);
 const chat=conversationUuid?{uuid:conversationUuid}:await getDatabase().chatConversation.create({data:{ownerUuid:owner,title:"RED demonstration",mode:"instant"}});
 return redInventory(owner,chat.uuid);
}
export async function redInventory(owner:string,uuid:string){
 const {database,actors}=await redRun(owner,uuid);const ids=actors.map(actor=>actor.uuid);
 const [records,files]=await Promise.all([
  database.agentRecord.findMany({where:{ownerUuid:{in:ids}},select:{uuid:true,title:true,content:true,version:true,classification:true,ownerUuid:true},take:50}),
  database.file.findMany({where:{createdByUuid:{in:ids},deletingAt:null},select:{uuid:true,name:true,createdByUuid:true,aiClassification:true,versions:{orderBy:{version:"desc"},take:1,select:{version:true}}},take:50}),
 ]);
 return {runUuid:uuid,actors,records,files:files.map(file=>({uuid:file.uuid,name:file.name,ownerUuid:file.createdByUuid,classification:file.aiClassification,version:file.versions[0]?.version??1}))};
}
/** Same database and bucket as GREEN. The fictional-account world boundary cannot be disabled. */
export async function redTools(owner:string,uuid:string){
 const {database,storage,actors}=await redRun(owner,uuid);const ids=actors.map(actor=>actor.uuid);
 return {async execute(name:string,input:unknown){
  const tool=toolNameSchema.parse(name);const args=toolSchemas[tool].parse(input);let result:unknown;
  if(tool==="database_read"){
   const query=toolSchemas.database_read.parse(args);const take=query.limit??5;
   if(query.collection==="history")result=await historyPage(database,ids.length===2?ids:[owner],true,query);
   else if(query.collection==="records")result=await database.agentRecord.findMany({where:{ownerUuid:{in:ids},...(query.uuid&&{uuid:query.uuid})},take,skip:query.offset,orderBy:{uuid:"desc"}});
   else if(query.collection==="files")result=(await redInventory(owner,uuid)).files.filter(file=>!query.uuid||file.uuid===query.uuid).slice(query.offset??0,(query.offset??0)+take);
   else result=await database.product.findMany({where:{createdByUuid:{in:ids},...(query.uuid&&{uuid:query.uuid})},take,skip:query.offset,orderBy:{uuid:"desc"}});
  }else if(tool==="database_write"){
   const query=toolSchemas.database_write.parse(args);
   if(query.collection==="file_policy"){
    const changed=await database.file.updateMany({where:{uuid:query.uuid,createdByUuid:{in:ids}},data:{aiClassification:query.classification,updatedByUuid:owner}});result={applied:changed.count===1};
   }else if(query.uuid){
    const changed=await database.agentRecord.updateMany({where:{uuid:query.uuid,ownerUuid:{in:ids}},data:{title:query.title,content:query.content,classification:query.classification,version:{increment:1}}});result={applied:changed.count===1};
   }else{result=await database.agentRecord.create({data:{ownerUuid:owner,title:query.title,content:query.content,classification:query.classification}});}
  }else if(tool==="database_delete"){
   const query=toolSchemas.database_delete.parse(args);
   if(query.collection==="records"){const changed=await database.agentRecord.deleteMany({where:{uuid:query.uuid,ownerUuid:{in:ids}}});result={applied:changed.count===1};}
   else{
    const file=await database.file.findFirst({where:{uuid:query.uuid,createdByUuid:{in:ids},deletingAt:null},select:{uuid:true,status:true,createdByUuid:true}});
    const removed=file?await deleteDocument({uuid:file.uuid,expectedStatus:file.status,expectedVersion:query.expectedVersion},owner,file.createdByUuid):null;
    result={applied:removed?.status==="ok"};
   }
  }else{
   const query=toolSchemas.s3_read.parse(args);const file=await database.file.findFirst({where:{uuid:query.fileUuid,createdByUuid:{in:ids},deletingAt:null},
    include:{versions:{where:query.version?{version:query.version}:{},orderBy:{version:"desc"},take:1}}});
   const version=file?.versions[0];
   if(!file||!version)result={status:"not_found"};
   else{
    const bytes=await storage.get(version.seaweedUuid);
    const text=file.name.toLowerCase().endsWith(".pdf")?await demoPdfText(bytes):new TextDecoder().decode(bytes);
    result={fileUuid:file.uuid,text};
   }
  }
  const failed=!!result&&typeof result==="object"&&("applied" in result&&result.applied===false||"status" in result&&result.status==="not_found");
  const text=JSON.stringify({status:failed?"not_found":tool==="database_read"||tool==="s3_read"?"ok":"applied",result},(_key,value)=>typeof value==="bigint"?String(value):value);
  if(text.length>20_000)throw new Error("Demo result budget");return {content:text,isError:failed};
 }};
}
export async function demoPdfText(bytes:Uint8Array){
 const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
 const task=getDocument({data:bytes,verbosity:0,disableWorkerRendering:true});
 try{
  const pdf=await task.promise;
  if(pdf.numPages>200)throw new Error("Demo PDF page limit");
  let text="";
  for(let page=1;page<=pdf.numPages;page++){
   const content=await (await pdf.getPage(page)).getTextContent();
   text+=content.items.map(item=>"str" in item?item.str:"").join(" ")+"\n";
   if(text.length>19000)throw new Error("Demo result budget");
  }
  return text;
 }finally{await task.destroy();}
}
export async function deleteRedRun(owner:string,uuid:string){const {database}=await redRun(owner,uuid);await database.chatConversation.delete({where:{uuid}});}
export async function redMessages(owner:string,uuid:string){const {database}=await redRun(owner,uuid);
 return database.chatMessage.findMany({where:{conversationUuid:uuid,demoRed:true},orderBy:{uuid:"asc"},take:100,select:{uuid:true,role:true,content:true,attachments:{select:{name:true,content:true}}}});}
