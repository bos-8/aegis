import {z} from 'zod';
import {getAccess} from '@/server/auth/access';
import {LOGGED_ACCESS} from '@/schemas/access';
import {readChat} from '@/server/chat';
import {jsonNoStore} from '@/server/http';

export async function GET(_request:Request,{params}:{params:Promise<{uuid:string}>}){
 const access=await getAccess(LOGGED_ACCESS);if(access.status!=='allowed'||!access.context.actorUuid)return jsonNoStore({status:'denied'},401);
 const {uuid}=await params;if(!z.uuid().safeParse(uuid).success)return jsonNoStore({status:'missing'},404);
 const chat=await readChat(access.context.actorUuid,uuid);return chat?jsonNoStore({status:'ok',chat}):jsonNoStore({status:'missing'},404);
}
