"use server";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {LOGGED_ACCESS} from "@/schemas/access";
import {withAccess} from "@/server/auth/access";
import {createProduct} from "@/server/create-product";

const fields = z.object({name:z.string().trim().min(1).max(255),description:z.string().trim().max(10000),
  price:z.string().trim().max(24)}).strict();
export async function createOwnedProduct(input: {name:string;description:string;price:string}) {
  return withAccess(LOGGED_ACCESS,async({actorUuid})=>{
    if(!actorUuid)return{status:"denied" as const};
    const parsed=fields.safeParse(input);if(!parsed.success)return{status:"invalid" as const};
    try {return await createProduct({...parsed.data,code:`USR_${randomUUID().replaceAll("-","")}`,currency:"PLN",status:"active"},actorUuid);}
    catch{return{status:"failed" as const};}
  });
}
