"use client";
import {useEffect,useId,useRef,useState,type CSSProperties} from 'react';
import {useTranslations} from 'next-intl';
import {Button,Throbber} from '@/ui/basic';
import {useNotifications} from '@/ui/components/notification-provider';
import {API_ROUTES} from '@/config/api-routes';
import {chatAttachmentLimit,chatDocumentTextLimit,chatDocumentPageLimit,chatRedactionPreviewSchema,type DocumentPreview,type ChatMessage,type ChatSummary} from '@/schemas/chat';
import {normalizePdfRun,type PdfTextRun} from '@/lib/pdf-text';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import styles from './pdf-document.module.css';

type TextContent=Awaited<ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['getTextContent']>>;
type Loaded={pdf:PDFDocumentProxy;pages:{content:TextContent;runs:PdfTextRun[];start:number;end:number}[];text:string};
type Rect={token:string;entity:string;left:number;top:number;width:number;height:number};
export type SavedDocument={conversation:ChatSummary;entry:ChatMessage};

export function PdfDocumentWorkspace({source,preview,conversationUuid,onSaved,onBusy,onClose}:{source:File|string;preview?:DocumentPreview;conversationUuid?:string;
 onSaved:(saved:SavedDocument)=>void;onBusy:(busy:boolean)=>void;onClose:()=>void}){
 const t=useTranslations('chat.pdf');const {pushNotification,removeNotification}=useNotifications();
 const noticeId=useId();const finished=useRef(false);
 const [loaded,setLoaded]=useState<Loaded|null>(null),[localPreview,setLocalPreview]=useState<DocumentPreview|null>(null);
 const [phase,setPhase]=useState('reading'),[progress,setProgress]=useState<number|undefined>(),[error,setError]=useState(false);
 const [failure,setFailure]=useState('failed');
 const [page,setPage]=useState(1),[active,setActive]=useState<string|null>(null),[tokens,setTokens]=useState(false);
 const analysis=preview??localPreview;
 useEffect(()=>{
  let cancelled=false;let task:ReturnType<typeof import('pdfjs-dist')['getDocument']>|undefined;
  const abort=new AbortController();onBusy(true);
  if(source instanceof File){pushNotification({id:noticeId,mode:'info',message:t('reading'),pending:true,persistent:true});pushNotification({id:noticeId+'-brief',mode:'info',message:t('reading'),pending:true,brief:true});}
  void(async()=>{try{
   const pdfjs=await import('pdfjs-dist');pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
   if(cancelled)return;
   const bytes=typeof source==='string'?new Uint8Array(await(await fetch(source,{signal:abort.signal,cache:'no-store'})).arrayBuffer()):new Uint8Array(await source.arrayBuffer());
   if(bytes.length>chatAttachmentLimit)throw new Error('File limit');
   if(cancelled)return;task=pdfjs.getDocument({data:bytes,useSystemFonts:true,disableWorkerRendering:true,maxImageSize:16*1024*1024,stopAtErrors:true});
   const pdf=await task.promise;if(pdf.numPages>chatDocumentPageLimit)throw new Error('Page limit');
   const pages:Loaded['pages']=[];let text='';let offset=0;
   for(let index=1;index<=pdf.numPages;index++){
    const item=await pdf.getPage(index),content=await item.getTextContent();const runs:PdfTextRun[]=[];const start=offset;
    for(const entry of content.items){if(!('str'in entry))continue;const run=normalizePdfRun(entry.str,offset);runs.push(run);text+=run.text+'\n';offset=run.end+1;}
    pages.push({content,runs,start,end:offset});if(offset>chatDocumentTextLimit)throw new Error('Text limit');
    if(!cancelled)setProgress(Math.round(index/pdf.numPages*100));
   }
   if(!text.trim())throw new Error('No text layer');
   if(!cancelled)setLoaded({pdf,pages,text});
  }catch(cause){if(!cancelled){finished.current=true;setFailure(cause instanceof Error&&/limit/i.test(cause.message)?'limit':'unreadable');setError(true);setPhase('failed');onBusy(false);
   if(source instanceof File){pushNotification({id:noticeId,mode:'error',message:t('failed'),persistent:true});pushNotification({id:noticeId+'-brief',mode:'error',message:t('failed'),brief:true,persistent:false});}
  }}})();
  return()=>{cancelled=true;abort.abort();void task?.destroy();if(!finished.current){removeNotification(noticeId);removeNotification(noticeId+'-brief');}};
 },[source,onBusy,noticeId,pushNotification,removeNotification,t]);
 useEffect(()=>{
  if(!loaded)return;
  if(analysis){queueMicrotask(()=>{if(analysis.source!==loaded.text){setError(true);setPhase('failed');}else setPhase('ready');onBusy(false);});return;}
  if(!(source instanceof File))return;
  let cancelled=false;const xhr=new XMLHttpRequest();const id=noticeId;
  const notify=(message:string,mode:'info'|'success'|'error',pending:boolean)=>{
   pushNotification({id,mode,message,pending,persistent:true});
   pushNotification({id:id+'-brief',mode,message,pending,brief:true,persistent:false});
  };
  queueMicrotask(()=>{if(!cancelled){onBusy(true);setPhase('uploading');setProgress(0);notify(t('uploading'),'info',true);}});
  xhr.open('POST',API_ROUTES.chatDocument);xhr.responseType='json';xhr.timeout=280000;
  xhr.upload.onprogress=event=>{if(event.lengthComputable)setProgress(Math.round(event.loaded/event.total*100));};
  xhr.upload.onload=()=>{setPhase('screening');setProgress(undefined);notify(t('screening'),'info',true);};
  const fail=()=>{if(cancelled)return;finished.current=true;setError(true);setPhase('failed');onBusy(false);notify(t('failed'),'error',false);};
  xhr.onerror=fail;xhr.ontimeout=fail;
  xhr.onload=()=>{if(cancelled)return;try{
   const saved=xhr.response;if(xhr.status!==200||saved?.status!=='ok'){setFailure(['safetyBlocked','safetyUnavailable','safetyLimit','safetyUnsupportedFile','invalid','limit'].includes(saved?.status)?saved.status:'failed');throw new Error('Preflight rejected');}
   const redaction=chatRedactionPreviewSchema.parse(saved.entry.redaction);if(!redaction.document||redaction.document.source!==loaded.text)throw new Error('Preview mismatch');
   finished.current=true;setLocalPreview(redaction.document);setPhase('ready');setProgress(100);onBusy(false);onSaved({...saved,entry:{...saved.entry,redaction}});notify(t('uploaded'),'success',false);
  }catch(cause){console.error('[pdf] preflight validation failed',{name:cause instanceof Error?cause.name:'unknown',reason:cause instanceof Error&&['Preflight rejected','Preview mismatch'].includes(cause.message)?cause.message:'client callback'});fail();}};
  const form=new FormData();form.set('file',source);form.set('text',loaded.text);form.set('requestUuid',crypto.randomUUID());if(conversationUuid)form.set('uuid',conversationUuid);xhr.send(form);
  return()=>{cancelled=true;xhr.abort();if(!finished.current){removeNotification(id);removeNotification(id+'-brief');}};
 },[source,loaded,analysis,conversationUuid,onSaved,onBusy,pushNotification,removeNotification,t,noticeId]);
 const masks=analysis?.masks??[];
 const choose=(token:string)=>{setActive(token);if(!loaded)return;const mask=masks.find(mask=>mask.token===token);if(!mask)return;
  const current=loaded.pages[page-1];if(mask.start<current.start||mask.start>=current.end)setPage(loaded.pages.findIndex(item=>mask.start>=item.start&&mask.start<item.end)+1);
 };
 const entries=[...new Map(masks.map(mask=>[mask.token,mask])).values()];
 return <section data-pdf-workspace data-pdf-status={error?'failed':phase} data-pdf-error={error?failure:undefined} className={styles.workspace} aria-label={t('title')}>
  <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2"><h2 className="min-w-0 flex-1 truncate font-semibold">{analysis?.name??(source instanceof File?source.name:t('title'))}</h2>
   <Button size="sm" disabled={page<=1} onClick={()=>setPage(value=>value-1)}>{t('previous')}</Button><span className="text-xs tabular-nums">{page}/{loaded?.pages.length??'…'}</span><Button size="sm" disabled={!loaded||page>=loaded.pages.length} onClick={()=>setPage(value=>value+1)}>{t('next')}</Button>
   <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={tokens} onChange={event=>setTokens(event.target.checked)}/>{t('tokens')}</label><Button size="sm" onClick={onClose}>{t('close')}</Button>
  </header>
  {(phase!=='ready'||error)&&<div className="space-y-2 px-4 py-3" role="status">{error?<p role="alert" className="text-error">{t(failure)}</p>:<Throbber label={t(phase)}/>}<progress aria-label={t('progress')} max={100} value={progress} className="h-2 w-full accent-primary"/></div>}
  <div className={styles.body}>
   {loaded&&analysis&&!error?<PdfPagePair loaded={loaded} page={page} analysis={analysis} active={active} tokens={tokens} onSelect={choose} onError={setError}/>:<div className="grid min-h-60 place-items-center text-sm text-muted-foreground">{t('preparing')}</div>}
   <aside className={styles.list} aria-label={t('findings')}><h3 className="mb-3 text-sm font-semibold">{t('findings')} ({entries.length})</h3>
    <ul className="space-y-2">{entries.map(mask=><li key={mask.token}><button data-pdf-finding={mask.token} data-active={active===mask.token} className={styles.entry} onMouseEnter={()=>choose(mask.token)} onFocus={()=>choose(mask.token)} onClick={()=>choose(mask.token)}>
     <span className="font-mono font-semibold text-success">{mask.token}</span><span>{mask.entity==='SECRET'?t('secret'):Array.from(analysis!.source).slice(mask.start,mask.end).join('')}</span>
    </button></li>)}</ul><p className="mt-3 text-xs text-muted-foreground">{t('localOnly')}</p>
   </aside>
  </div>
 </section>;
}

function PdfPagePair({loaded,page,analysis,active,tokens,onSelect,onError}:{loaded:Loaded;page:number;analysis:DocumentPreview;active:string|null;tokens:boolean;onSelect:(token:string)=>void;onError:(failed:boolean)=>void}){
 const t=useTranslations('chat.pdf');const original=useRef<HTMLDivElement>(null),redacted=useRef<HTMLDivElement>(null);
 const [width,setWidth]=useState(500),[rectangles,setRectangles]=useState<Rect[]>([]),[ready,setReady]=useState(false);
 useEffect(()=>{const node=original.current;if(!node)return;const observer=new ResizeObserver(([entry])=>setWidth(Math.floor(entry.contentRect.width)));observer.observe(node);return()=>observer.disconnect();},[]);
 useEffect(()=>{
  let cancelled=false;let render:ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']>|undefined;let layer:InstanceType<typeof import('pdfjs-dist')['TextLayer']>|undefined;
  void(async()=>{try{
   await Promise.resolve();if(cancelled)return;setReady(false);
   const pdfjs=await import('pdfjs-dist'),pdfPage=await loaded.pdf.getPage(page);const scale=Math.min(1.5,width/pdfPage.getViewport({scale:1}).width);const viewport=pdfPage.getViewport({scale});
   const left=original.current!,right=redacted.current!;const canvas=document.createElement('canvas'),copy=document.createElement('canvas');const ratio=Math.min(2,devicePixelRatio||1);
   canvas.width=copy.width=Math.ceil(viewport.width*ratio);canvas.height=copy.height=Math.ceil(viewport.height*ratio);left.replaceChildren(canvas);right.replaceChildren(copy);
   const context=canvas.getContext('2d')!,output=copy.getContext('2d')!;
   render=pdfPage.render({canvas,canvasContext:context,viewport,transform:[ratio,0,0,ratio,0,0]});await render.promise;if(cancelled)return;
   const text=document.createElement('div');text.className=styles.textLayer;text.setAttribute('aria-hidden','true');text.style.setProperty('--total-scale-factor',String(scale));left.append(text);
   const content=loaded.pages[page-1];layer=new pdfjs.TextLayer({textContentSource:content.content,container:text,viewport});await layer.render();if(cancelled)return;
   const base=left.getBoundingClientRect();const rects:Rect[]=[];
   for(const mask of analysis.masks){
    if(mask.end<=content.start||mask.start>=content.end)continue;const before=rects.length;
    for(let index=0;index<content.runs.length;index++){
     const run=content.runs[index];if(mask.end<=run.start||mask.start>=run.end)continue;const node=layer.textDivs[index]?.firstChild;
     if(!node||node.nodeType!==Node.TEXT_NODE)continue;
     const begin=Math.max(mask.start,run.start)-run.start,end=Math.min(mask.end,run.end)-run.start;
     const range=document.createRange();range.setStart(node,run.starts[begin]);range.setEnd(node,run.ends[end-1]);
     for(const bounds of range.getClientRects())if(bounds.width&&bounds.height)rects.push({token:mask.token,entity:mask.entity,left:Math.max(0,bounds.left-base.left-1),top:Math.max(0,bounds.top-base.top-1),width:bounds.width+2,height:bounds.height+2});
    }
    if(rects.length===before)throw new Error('Unmapped sensitive text');
   }
   text.remove();output.drawImage(canvas,0,0);output.setTransform(ratio,0,0,ratio,0,0);output.fillStyle=tokens?'#fff':'#111';
   for(const rect of rects)output.fillRect(rect.left,rect.top,rect.width,rect.height);
   if(!cancelled){setRectangles(rects.map(rect=>({...rect,left:rect.left/base.width*100,top:rect.top/base.height*100,width:rect.width/base.width*100,height:rect.height/base.height*100})));setReady(true);}
  }catch(error){if(!cancelled&&!(error instanceof Error&&error.name==='RenderingCancelledException'))onError(true);}})();
  return()=>{cancelled=true;render?.cancel();layer?.cancel();};
 },[loaded,page,analysis,width,tokens,onError]);
 const overlay=(side:string)=>ready&&rectangles.map((rect,index)=><button key={index} data-pdf-token={rect.token} data-pdf-side={side} data-active={rect.token===active} aria-label={`${rect.entity} ${rect.token}`} title={rect.token}
  className={`${styles.overlay} ${side==='redacted'&&tokens?styles.token:''}`} style={{left:`${rect.left}%`,top:`${rect.top}%`,width:`${rect.width}%`,height:`${rect.height}%`} as CSSProperties}
  onMouseEnter={()=>onSelect(rect.token)} onFocus={()=>onSelect(rect.token)} onClick={()=>onSelect(rect.token)}>{side==='redacted'&&tokens?rect.token:''}</button>);
 return <div className={styles.pages} data-pdf-pair data-ready={ready}>
  <figure className="min-w-0"><figcaption className="mb-2 text-sm font-semibold">{t('original')}</figcaption><div className={styles.page}><div ref={original}/>{overlay('original')}</div></figure>
  <figure className="min-w-0"><figcaption className="mb-2 text-sm font-semibold">{t('redacted')}</figcaption><div className={`${styles.page} ${styles.redacted}`}><div ref={redacted}/>{overlay('redacted')}{!ready&&<div className="absolute inset-0 grid place-items-center bg-background text-sm">{t('preparing')}</div>}</div></figure>
 </div>;
}
