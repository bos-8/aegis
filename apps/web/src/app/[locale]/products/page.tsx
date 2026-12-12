import {Suspense} from "react";
import {getTranslations} from "next-intl/server";
import {LOGGED_ACCESS} from "@/schemas/access";
import {requireAccess} from "@/server/auth/access";
import {getDatabase} from "@/server/database";
import {OwnedProductForm} from "@/ui/components/owned-workspace";
export const instant=false;
async function Products(){
 const access=await requireAccess(LOGGED_ACCESS);const t=await getTranslations("common.workspace");
 const rows=await getDatabase().product.findMany({where:(access.roleLevel??0)>=80?{}:{createdByUuid:access.actorUuid!},orderBy:{createdAt:"desc"},take:100,select:{uuid:true,name:true,description:true,price:true,currency:true}});
 return <section className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6"><h1 className="text-2xl font-semibold">{t("products")}</h1><p className="text-sm text-muted-foreground">{t("ownership")}</p><OwnedProductForm/>
  <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-border"><th className="p-3">{t("name")}</th><th className="p-3">{t("description")}</th><th className="p-3">{t("price")}</th></tr></thead>
   <tbody>{rows.map(row=><tr key={row.uuid} className="border-b border-border"><td className="p-3">{row.name}</td><td className="p-3 whitespace-pre-wrap">{row.description}</td><td className="p-3 tabular-nums">{row.price.toString()} {row.currency}</td></tr>)}</tbody></table>{!rows.length&&<p className="py-4 text-sm text-muted-foreground">{t("empty")}</p>}</div>
 </section>;
}
export default function Page(){return <Suspense fallback={null}><Products/></Suspense>;}
