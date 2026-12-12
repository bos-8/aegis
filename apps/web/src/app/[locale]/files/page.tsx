import {Suspense} from "react";
import {getTranslations} from "next-intl/server";
import {LOGGED_ACCESS} from "@/schemas/access";
import {requireAccess} from "@/server/auth/access";
import {getDatabase} from "@/server/database";
import {OwnedFileUpload} from "@/ui/components/owned-workspace";
export const instant=false;
async function Files(){
 const access=await requireAccess(LOGGED_ACCESS);const t=await getTranslations("common.workspace");
 const rows=await getDatabase().file.findMany({where:{deletingAt:null,...((access.roleLevel??0)>=80?{}:{createdByUuid:access.actorUuid!})},orderBy:{createdAt:"desc"},take:100,
  select:{uuid:true,name:true,aiClassification:true,versions:{orderBy:{version:"desc"},take:1,select:{version:true,size:true}}}});
 return <section className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6"><h1 className="text-2xl font-semibold">{t("files")}</h1><p className="text-sm text-muted-foreground">{t("ownership")}</p><OwnedFileUpload/>
  <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-border"><th className="p-3">{t("name")}</th><th className="p-3">{t("size")}</th><th className="p-3">{t("access")}</th></tr></thead>
   <tbody>{rows.map(row=><tr key={row.uuid} className="border-b border-border"><td className="p-3"><a className="text-primary underline" href={`/api/v1/files/${row.uuid}?version=${row.versions[0]?.version??1}`}>{row.name}</a></td><td className="p-3 tabular-nums">{row.versions[0]?.size.toString()} B</td><td className="p-3">{t(row.aiClassification==="ai_allowed"?"aiAllowed":"private")}</td></tr>)}</tbody></table>{!rows.length&&<p className="py-4 text-sm text-muted-foreground">{t("empty")}</p>}</div>
 </section>;
}
export default function Page(){return <Suspense fallback={null}><Files/></Suspense>;}
