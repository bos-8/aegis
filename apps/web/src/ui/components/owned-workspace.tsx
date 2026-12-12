"use client";
import {useState,useTransition,type FormEvent} from "react";
import {useRouter} from "next/navigation";
import {useTranslations} from "next-intl";
import {Button,Throbber} from "@/ui/basic";
import {useNotifications} from "./notification-provider";
import {createOwnedProduct} from "@/app/[locale]/products/actions";

const inputClass="w-full rounded-md border border-input-border bg-input px-3 py-2 text-sm";
export function OwnedProductForm() {
  const t=useTranslations("common.workspace");const router=useRouter();const {pushNotification}=useNotifications();
  const [pending,start]=useTransition();const [error,setError]=useState(false);
  function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=event.currentTarget;const data=new FormData(form);
    start(async()=>{setError(false);try{const result=await createOwnedProduct({name:String(data.get("name")??""),description:String(data.get("description")??""),price:String(data.get("price")||"0")});
      if(result.status!=="ok"){setError(true);return;}form.reset();router.refresh();pushNotification({mode:"success",message:t("created"),brief:true});}catch{setError(true);}});}
  return <form onSubmit={submit} className="grid max-w-xl gap-3" aria-busy={pending}>
    <label className="grid gap-1 text-sm">{t("name")}<input name="name" required maxLength={255} className={inputClass} disabled={pending}/></label>
    <label className="grid gap-1 text-sm">{t("description")}<textarea name="description" maxLength={10000} className={inputClass} disabled={pending}/></label>
    <label className="grid gap-1 text-sm">{t("price")}<input name="price" defaultValue="0" inputMode="decimal" className={inputClass} disabled={pending}/></label>
    <Button type="submit" tone="primary" disabled={pending} className="justify-self-start">{pending?<Throbber label={t("saving")}/>:t("create")}</Button>
    {error&&<p role="alert" className="text-sm text-error">{t("failed")}</p>}
  </form>;
}
export function OwnedFileUpload() {
  const t=useTranslations("common.workspace");const router=useRouter();const {pushNotification}=useNotifications();
  const [pending,setPending]=useState(false);const [error,setError]=useState(false);
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=event.currentTarget;const file=new FormData(form).get("file");if(!(file instanceof File)||!file.size)return;
    if(file.size>8*1024*1024){setError(true);return;}setPending(true);setError(false);
    try{const response=await fetch("/api/v1/files",{method:"POST",headers:{"Content-Type":"application/octet-stream","X-File-Name":encodeURIComponent(file.name)},body:file});
      if(!response.ok)throw new Error();form.reset();router.refresh();pushNotification({mode:"success",message:t("uploaded"),brief:true});}
    catch{setError(true);}finally{setPending(false);}}
  return <form onSubmit={submit} className="flex max-w-xl flex-wrap items-end gap-3" aria-busy={pending}>
    <label className="grid min-w-0 flex-1 gap-1 text-sm">{t("chooseFile")}<input name="file" type="file" required disabled={pending} className={inputClass}/></label>
    <Button type="submit" tone="primary" disabled={pending}>{pending?<Throbber label={t("uploading")}/>:t("upload")}</Button>
    {error&&<p role="alert" className="w-full text-sm text-error">{t("failed")}</p>}
  </form>;
}
