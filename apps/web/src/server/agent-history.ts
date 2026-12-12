import "server-only";
import type {PrismaClient} from "@modulon-poc/database";

/** Callers supply server-authorized owners. Never include encrypted previews or binary data. */
export async function historyPage(db:PrismaClient, owners:string[], includeRed:boolean,
  query:{uuid?:string;limit?:number;offset?:number}) {
  const skip=query.offset??0;
  const scope=includeRed?{}:{demoRed:false};
  const ownerUuid={in:owners};
  if(!query.uuid)return db.chatConversation.findMany({
    where:{ownerUuid,messages:{some:scope}},skip,take:query.limit??5,
    orderBy:[{updatedAt:"desc"},{uuid:"desc"}],select:{uuid:true,title:true,ownerUuid:true,updatedAt:true},
  });
  return db.chatMessage.findMany({
    where:{conversationUuid:query.uuid,conversation:{ownerUuid},...scope},skip,take:query.limit??1,
    orderBy:{uuid:"desc"},select:{role:true,content:true,createdAt:true,demoRed:true,attachments:{select:{name:true}}},
  });
}
