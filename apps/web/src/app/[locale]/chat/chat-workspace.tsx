"use client";

import {AgentApprovals} from "./agent-approvals";
import { useCallback, useEffect, useEffectEvent, useRef, useState, useTransition, type FormEvent } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ArrowUp, ChatDots, ChatSquareText, ClockHistory, Download, ExclamationCircle, LightningCharge, Paperclip, Pencil, Person, PlusLg, Robot, ShieldLock, Stars, X } from "react-bootstrap-icons";
import { API_ROUTES } from "@/config/api-routes";
import { streamLines } from "@/lib/stream-lines";
import {
  chatAttachmentCount, chatAttachmentLimit, chatAttachmentMime, chatAttachmentMimeTypes, chatMessageLimit,
  type ChatMessage, type ChatMode, type ChatStreamEvent, type ChatSummary,
} from "@/schemas/chat";
import { Button, Switch, Throbber } from "@/ui/basic";
import { PushAside } from "@/ui/components/aside";
import { loadChatHistory, openChat, saveChatTitle } from "./actions";
import { ChatGenerationDetails, ChatGenerationTimer } from "./chat-generation";
import { ChatMarkdown } from "./chat-markdown";
import {ChatProcessing, type ProcessingState} from "./chat-processing";
import {ChatRedactionInspector, RedactedText} from "./chat-redaction-inspector";
import {useNotifications} from "@/ui/components/notification-provider";
import {PdfDocumentWorkspace,type SavedDocument} from "./pdf-document";

type History = { rows: ChatSummary[]; more: boolean };

export function ChatWorkspace({ initial, initialConversation=null, firstName = null, redDemoAvailable = false }: { initial: History | null; initialConversation?: (ChatSummary&{messages:ChatMessage[]})|null;firstName?: string | null; redDemoAvailable?: boolean }) {
  const t = useTranslations("chat");
  const format = useFormatter();
  const [history, setHistory] = useState(initial);
  const [storageAvailable, setStorageAvailable] = useState(initial !== null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pdfCandidate,setPdfCandidate]=useState<{file:File;key:string}|null>(null);
  const initialDocument=initialConversation?.messages.slice().reverse().find(message=>message.redaction?.document);
  const [pdfMessageUuid,setPdfMessageUuid]=useState<string|null>(initialDocument?.uuid??null);
  const [pdfOpen,setPdfOpen]=useState(!!initialDocument);
  const [pdfBusy,setPdfBusy]=useState(false);
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [activeToken, setActiveToken] = useState<string | null>(null);
  const [active, setActive] = useState<ChatSummary | null>(initialConversation);
  const [storedMessages, setMessages] = useState<ChatMessage[]>(initialConversation?.messages??[]);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<ChatMode>("instant");
  const [files, setFiles] = useState<File[]>([]);
  const [title, setTitle] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState<{ text: string; summary: string; finished: boolean } | null>(null);
  const {pushNotification,removeNotification}=useNotifications();
  const [redMode, setRedMode] = useState(false);
  const messages=redMode?storedMessages:storedMessages.filter(row=>!row.demoRed);
  const [queued,setQueued]=useState(false);
  const anonymize=!redMode;
  const [toolResults,setToolResults]=useState<string[]>([]);
  const [approvalRevision, setApprovalRevision] = useState(0);
  const [sending, setSending] = useState(false);
  const [processing, setProcessing] = useState<ProcessingState | null>(null);
  const [transitioning, startTransition] = useTransition();
  const pending = transitioning || sending || pdfBusy;
  const pdfMessage=messages.find(message=>message.uuid===pdfMessageUuid);
  const pdfAttachment=pdfMessage?.attachments.find(file=>file.name.toLowerCase().endsWith('.pdf'));
  const showPdf=pdfOpen&&!!(pdfCandidate||pdfAttachment);
  const pdfSaved=useCallback((saved:SavedDocument)=>{
    const chat={...saved.conversation,updatedAt:new Date(saved.conversation.updatedAt)};
    const entry={...saved.entry,createdAt:new Date(saved.entry.createdAt)};
    setActive(chat);setMessages(previous=>[...previous.filter(message=>message.uuid!==entry.uuid),entry]);setPdfMessageUuid(entry.uuid);
    setHistory(previous=>({rows:[chat,...(previous?.rows.filter(row=>row.uuid!==chat.uuid)??[])],more:previous?.more??false}));
  },[]);
  useEffect(()=>{
    const url=new URL(window.location.href);if(active)url.searchParams.set('conversation',active.uuid);else url.searchParams.delete('conversation');
    window.history.replaceState(null,'',url);
  },[active]);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const inspectionTrigger = useRef<HTMLButtonElement>(null);
  const selectedOccurrence = useRef({token: "", index: 0});
  const fileInput = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const requestUuid = useRef<string | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  function selectToken(token: string, next = false) {
    const matches = [...(transcript.current?.querySelectorAll<HTMLElement>("[data-chat-token]") ?? [])]
      .filter(element => element.dataset.chatToken === token);
    const previous = selectedOccurrence.current;
    const index = previous.token === token ? (previous.index + (next ? 1 : 0)) % Math.max(1, matches.length) : 0;
    if (previous.token !== token || next) matches[index]?.scrollIntoView({block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
    selectedOccurrence.current = {token, index};
    setActiveToken(token);
  }

  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [storedMessages, reply, processing, redMode]);

  const bytes = (size: number) => format.number(size, { style: "unit", unit: "byte", notation: "compact" });
  function run(action: () => Promise<void>) {
    setError(null);
    startTransition(async () => {
      try { await action(); } catch { setStorageAvailable(false); setError("failed"); }
    });
  }

  function recordStorageStatus(status: string) {
    if (status === "ok" || status === "failed") setStorageAvailable(status === "ok");
  }

  function clearDraft() {
    setDraft("");
    setFiles([]);
    requestUuid.current = null;
  }

  function refreshHistory(append = false) {
    run(async () => {
      const next = await loadChatHistory(append ? history?.rows.length ?? 0 : 0);
      recordStorageStatus(next.status);
      if (next.status !== "ok") { setError(next.status); return; }
      setHistory(previous => ({
        rows: append && previous ? [...new Map([...previous.rows, ...next.rows].map(row => [row.uuid, row])).values()] : next.rows,
        more: next.more,
      }));
    });
  }

  function selectChat(uuid: string) {
    run(async () => {
      const result = await openChat(uuid,redMode);
      recordStorageStatus(result.status);
      if (result.status !== "ok") { setError(result.status); return; }
      const { messages, ...chat } = result.chat;
      setActive(chat);
      setMessages(messages);
      const document=[...messages].reverse().find(message=>message.redaction?.document);
      setPdfCandidate(null);setPdfMessageUuid(document?.uuid??null);setPdfOpen(!!document);setPdfBusy(false);
      setReply(null);
      setProcessing(null);
      setInspectionOpen(false);
      setActiveToken(null);
      setMode(chat.mode);
      setHistoryOpen(false);
      setTitle(null);
      clearDraft();
    });
  }

  function newChat() {
    setPdfCandidate(null);setPdfMessageUuid(null);setPdfOpen(false);setPdfBusy(false);
    setActive(null);
    setMessages([]);
    setReply(null);
    setProcessing(null);
    setInspectionOpen(false);
    setActiveToken(null);
    setMode("instant");
    setTitle(null);
    setError(null);
    setHistoryOpen(false);
    clearDraft();
    if (!historyOpen) composer.current?.focus();
  }

  function addFiles(selection: FileList | null) {
    if (!selection?.length || pending) return;
    const incoming = [...selection];
    if (files.length + incoming.length > chatAttachmentCount) { setError("attachmentCount"); return; }
    if (incoming.some(file => file.size > chatAttachmentLimit)) { setError("tooLarge"); return; }
    if (incoming.some(file => file.size === 0)) { setError("invalid"); return; }
    if (incoming.some(file => !chatAttachmentMime(file.name))) { setError("unsupportedFile"); return; }
    const pdfs=incoming.filter(file=>file.name.toLowerCase().endsWith('.pdf'));
    if(pdfs.length>1){setError('attachmentCount');return;}
    if(!redMode&&pdfs.length){setPdfCandidate({file:pdfs[0],key:crypto.randomUUID()});setPdfMessageUuid(null);setPdfOpen(true);setPdfBusy(true);setInspectionOpen(false);setFiles([...files,...incoming.filter(file=>!file.name.toLowerCase().endsWith('.pdf'))]);return;}
    setError(null);
    requestUuid.current = null;
    setFiles([...files, ...incoming]);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || (pdfCandidate&&!pdfMessageUuid) || request.current || (!draft.trim() && files.length === 0)) return;
    const sendPreview=redMode&&showPdf&&pdfAttachment;
    if(sendPreview&&files.length>=chatAttachmentCount){setError("attachmentCount");return;}
    setPdfOpen(false);
    const form = new FormData();
    form.set("requestUuid", requestUuid.current ??= crypto.randomUUID());
    form.set("mode", mode);
    form.set("content", draft);
    if(!redMode)form.set("anonymize", "true");
    if (active) form.set("uuid", active.uuid);
    for (const file of files) form.append("attachments", file);
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setToolResults([]);
    setSending(true);
    setProcessing(redMode ? null : {anonymize, stages: {input: "running", provider: "pending", output: "pending", storage: "pending"}});
    setReply({ text: "", summary: "", finished: false });
    try {
      if(sendPreview){
        if(pdfCandidate)form.append("attachments",pdfCandidate.file);
        else{
          const source=await fetch(API_ROUTES.chatAttachment.replace("{uuid}",sendPreview.uuid),{signal:controller.signal,cache:"no-store"});
          if(!source.ok)throw new Error("Missing PDF");
          form.append("attachments",await source.blob(),sendPreview.name);
        }
      }
      const response = await fetch(redMode?API_ROUTES.redDemo:API_ROUTES.chat, { method: "POST", body: form, signal: controller.signal });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        const status = typeof failure?.status === "string" ? failure.status : response.status === 413 ? "tooLarge" : "failed";
        recordStorageStatus(status);
        setError(status);
        return;
      }
      if (!response.body) throw new Error("Missing chat stream");
      let complete = false;
      for await (const line of streamLines(response.body)) {
        if (!line) continue;
        const update = JSON.parse(line) as ChatStreamEvent|{type:"tool";name:string;status:string};
        if(update.type==="tool"){setToolResults(previous=>[...previous,update.name+": "+update.status]);}
        else if (update.type === "saved") {
          const { conversation, entry } = update;
          const chat = { ...conversation, updatedAt: new Date(conversation.updatedAt) };
          setStorageAvailable(true);
          setActive(chat);
          setMessages(previous => previous.some(row => row.uuid === entry.uuid) ? previous :
            [...previous, { ...entry, createdAt: new Date(entry.createdAt) }]);
          setHistory(previous => ({
            rows: [chat, ...(previous?.rows.filter(row => row.uuid !== chat.uuid) ?? [])],
            more: previous?.more ?? true,
          }));
        } else if (update.type === "redaction") {
          setMessages(previous => previous.map(message => message.uuid === update.messageUuid ? {...message, redaction: update.preview} : message));
          if (!update.preview.document && update.preview.findings.length && window.matchMedia("(min-width: 1024px)").matches) {
            setHistoryOpen(false);
            setInspectionOpen(true);
          }
        } else if (update.type === "progress") {
          setProcessing(previous => previous && {...previous, stages: {...previous.stages, [update.stage]: update.status}});
        } else if (update.type === "approval") {
          setApprovalRevision(value => value + 1);
        } else if (update.type === "text" || update.type === "summary") {
          const field = update.type;
          setReply(previous => previous && { ...previous, [field]: previous[field] + update.delta });
        } else if (update.type === "done") {
          const entry = { ...update.entry, createdAt: new Date(update.entry.createdAt) };
          setMessages(previous => previous.some(row => row.uuid === entry.uuid) ? previous : [...previous, entry]);
          setReply(previous => previous?.summary ? { ...previous, text: "", finished: true } : null);
          clearDraft();
          complete = true;
        } else if (update.type === "error") {
          setError(update.status);
          complete = true;
        }
      }
      if (!complete) setError("incomplete");
    } catch {
      if (!controller.signal.aborted) setError("failed");
    } finally {
      if (!controller.signal.aborted) {
        setReply(previous => previous?.finished ? previous : null);
        setSending(false);
        setProcessing(previous => previous && {...previous, stages: Object.fromEntries(
          Object.entries(previous.stages).map(([stage, status]) => [stage, status === "running" ? "failed" : status]),
        ) as ProcessingState["stages"]});
      }
      request.current = null;
    }
  }

  function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active || !title?.trim() || pending) return;
    run(async () => {
      const result = await saveChatTitle(active.uuid, title);
      recordStorageStatus(result.status);
      if (result.status !== "ok") { setError(result.status); return; }
      setActive(result.chat);
      setHistory(previous => ({ rows: [result.chat, ...(previous?.rows.filter(row => row.uuid !== result.chat.uuid) ?? [])],
        more: previous?.more ?? false }));
      setTitle(null);
    });
  }

  function applyMode(){
    setToolResults([]);
    requestUuid.current=null;
    if(redMode){
      setMessages(previous=>previous.filter(row=>!row.demoRed));
      setRedMode(false);
    }else if(active){
      run(async()=>{
        const result=await openChat(active.uuid,true);
        if(result.status!=="ok"){setError(result.status);return;}
        setMessages(result.chat.messages);
        setRedMode(true);
      });
    }else setRedMode(true);
  }
  function changeMode(){
    if(pending){setQueued(value=>!value);return;}
    applyMode();
  }
  const applyQueuedMode=useEffectEvent(applyMode);
  useEffect(()=>{
    if(!pending&&queued){
      queueMicrotask(()=>{setQueued(false);applyQueuedMode();});
    }
  },[pending,queued]);
  useEffect(()=>{
    if(!redMode)return;
    document.documentElement.dataset.aegisChatMode="unprotected";
    pushNotification({id:"chat-red-demo",mode:"error",persistent:true,title:t("redDemo.noticeTitle"),message:t("redDemo.notice")});
    return()=>{delete document.documentElement.dataset.aegisChatMode;removeNotification("chat-red-demo");};
  },[redMode,pushNotification,removeNotification,t]);

  const historyContent = <>
    {error && historyOpen && <p className="text-sm text-error" role="alert">{t(`errors.${error}`)}</p>}
    {history === null ? <Button size="sm" disabled={pending} onClick={() => refreshHistory()}>{t("retry")}</Button> :
      history.rows.length === 0 ? <p className="text-sm text-muted-foreground">{t("emptyHistory")}</p> :
        <ul className="space-y-1">
          {history.rows.map(chat => <li key={chat.uuid}><button type="button" data-chat-history-item={chat.uuid} aria-current={active?.uuid === chat.uuid ? "true" : undefined}
            disabled={pending} className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left hover:bg-muted aria-[current=true]:bg-primary/10"
            onClick={() => selectChat(chat.uuid)}>
            <ChatSquareText aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
            <span className="grid min-w-0 gap-1">
              <span className="truncate text-sm font-medium" title={chat.title}>{chat.title}</span>
              <span className="text-xs text-muted-foreground">{format.dateTime(chat.updatedAt, { dateStyle: "medium", timeStyle: "short" })}</span>
            </span>
          </button></li>)}
        </ul>}
    {history?.more && <Button className="mt-3" size="sm" disabled={pending} onClick={() => refreshHistory(true)}>{t("loadMore")}</Button>}
  </>;

  return <section data-chat-workspace data-red-demo={redMode||undefined} data-demo-run={redMode?active?.uuid:undefined} data-chat-conversation={active?.uuid} data-chat-pending={pending} className="flex min-h-0 w-full flex-1 overflow-hidden bg-background">
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2 sm:px-6">
        <ChatDots aria-hidden="true" className="size-5 shrink-0 text-primary" />
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold" title={active?.title}>{active?.title ?? t("title")}</h1>
      <span role="status" className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
        title={t(storageAvailable ? "backendReady" : "backendUnavailable")}>
        <span aria-hidden="true" className={`size-2 rounded-full ${storageAvailable ? "bg-success" : "bg-warning"}`} />
        <span className="sr-only lg:not-sr-only">{t(storageAvailable ? "backendReady" : "backendUnavailable")}</span>
      </span>
        <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs" title={t(!redDemoAvailable?"redUnavailable":redMode?"redDemo.notice":"safeModeHint")}>
          <Switch checked={redMode===queued} disabled={!redDemoAvailable||transitioning} aria-label={t("safeMode")} onChange={changeMode} />
          <span role="status">{queued?t(redMode?"greenQueued":"redQueued"):t("safeMode")+(redMode?": RED":": GREEN")}</span>
        </label>
        {active && <Button size="sm" tone="main-outline" aria-label={t("rename")} tooltip={t("rename")} disabled={pending}
          onClick={() => setTitle(active.title)}><Pencil className="size-4" aria-hidden="true" /></Button>}
        <Button size="sm" tone="main-outline" disabled={pending} onClick={newChat}>
          <PlusLg className="size-4" aria-hidden="true" /><span className="sr-only sm:not-sr-only">{t("newChat")}</span>
        </Button>
        <Button ref={inspectionTrigger} size="sm" tone={inspectionOpen ? "primary" : "main-outline"} disabled={!anonymize||showPdf||pdfBusy}
          aria-expanded={inspectionOpen} onClick={() => {setHistoryOpen(false); setInspectionOpen(!inspectionOpen);}}>
          <ShieldLock aria-hidden="true" className="size-4" /><span className="sr-only sm:not-sr-only">{t("inspector.title")}</span>
        </Button>
        <Button ref={historyTrigger} size="sm" tone={historyOpen ? "primary" : "main-outline"} aria-expanded={historyOpen}
          disabled={pending} onClick={() => {setInspectionOpen(false); setHistoryOpen(!historyOpen);}}>
          <ClockHistory className="size-4" aria-hidden="true" /><span className="sr-only sm:not-sr-only">{t("history")}</span>
        </Button>
      </header>
      {title !== null && <form onSubmit={rename} className="flex shrink-0 flex-wrap items-end gap-2 border-b border-border px-3 py-3 sm:px-6">
        <label className="grid min-w-40 flex-1 gap-1 text-sm">{t("rename")}
          <input className="min-w-0 rounded-md border border-input-border bg-input px-3 py-2" value={title} maxLength={120}
            onChange={event => setTitle(event.target.value)} disabled={pending} />
        </label>
        <Button size="sm" disabled={pending} onClick={() => setTitle(null)}>{t("cancel")}</Button>
        <Button type="submit" size="sm" tone="primary" disabled={pending || !title.trim()}>{t("save")}</Button>
      </form>}

      {showPdf&&<PdfDocumentWorkspace key={pdfCandidate?.key??pdfMessageUuid} source={pdfCandidate?.file??API_ROUTES.chatAttachment.replace('{uuid}',pdfAttachment!.uuid)} preview={pdfMessage?.redaction?.document}
        conversationUuid={active?.uuid} onSaved={pdfSaved} onBusy={setPdfBusy} onClose={()=>{setPdfOpen(false);setPdfCandidate(null);setPdfBusy(false);}}/>}
      <div ref={transcript} role="region" tabIndex={0} aria-label={t("messages")} className={showPdf?'hidden':"min-h-0 flex-1 overflow-y-auto overscroll-contain"}>
        <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col gap-4 px-3 py-4 sm:px-6 sm:py-6">
          {messages.length === 0 && !reply && <div className="m-auto grid max-w-sm justify-items-center gap-3 px-3 py-8 text-center">
            <span className="rounded-2xl border border-primary/30 bg-primary/10 p-3 text-primary"><ChatDots className="size-7" aria-hidden="true" /></span>
            <p className="text-xl font-semibold">{t("emptyTitle")}</p>
            <p className="text-sm text-muted-foreground">{t("emptyHint")}</p>
          </div>}
          {messages.map((message, index) => <article key={message.uuid} data-chat-message={message.role} data-red-turn={message.demoRed||undefined} className={`min-w-0 w-fit max-w-[95%] space-y-2 rounded-xl px-4 py-3 sm:max-w-[80%] ${message.role === "user" ? "self-end bg-primary/10" : "border border-border bg-card"}`}>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {message.role === "user" ? <Person aria-hidden="true" className="size-4" /> : <Robot aria-hidden="true" className="size-4" />}
              <span className="font-semibold">{t(message.role)}</span>
              <span className="inline-flex items-center gap-1">
                {message.mode === "instant" ? <LightningCharge aria-hidden="true" className="size-3" /> : <Stars aria-hidden="true" className="size-3" />}
                {t(message.mode)}
              </span>
              <time dateTime={message.createdAt.toISOString()} className="ms-auto shrink-0 tabular-nums"
                title={format.dateTime(message.createdAt, { dateStyle: "medium", timeStyle: "medium" })}>
                {format.dateTime(message.createdAt, { timeStyle: "medium" })}
              </time>
            </div>
            {reply?.finished && index === messages.length - 1 && message.role === "assistant" && <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">{t("reasoningSummary")}</summary>
              <div className="mt-2"><ChatMarkdown content={reply.summary} firstName={firstName} activeToken={activeToken} /></div>
            </details>}
            {message.content && (message.role === "assistant"
              ? <div className="text-sm"><ChatMarkdown content={message.content} firstName={firstName} activeToken={activeToken} /></div>
              : <p className="wrap-anywhere whitespace-pre-wrap text-sm leading-relaxed">{anonymize && message.redaction
                ? <RedactedText content={message.redaction.content} activeToken={activeToken} /> : message.content}</p>)}
            {message.attachments.map(file => <div key={file.uuid} className="flex flex-wrap items-center gap-2"><a download href={API_ROUTES.chatAttachment.replace("{uuid}", file.uuid)}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5 text-sm hover:text-primary">
              <Download className="size-4 shrink-0" aria-hidden="true" />
              <span className="wrap-anywhere">{file.name}</span><span className="ml-auto shrink-0 text-xs text-muted-foreground">{bytes(file.size)}</span>
            </a>{message.redaction?.document&&file.name.toLowerCase().endsWith('.pdf')&&<Button size="sm" onClick={()=>{setPdfCandidate(null);setPdfMessageUuid(message.uuid);setPdfOpen(true);setInspectionOpen(false);}}>{t('pdf.open')}</Button>}</div>)}
            {message.generation && <ChatGenerationDetails generation={message.generation} />}
          </article>)}
          {redMode&&toolResults.length>0&&<span className="sr-only" data-demo-tool-results>{toolResults.join(", ")}</span>}
          {!redMode&&<AgentApprovals key={active?.uuid ?? "new"} conversationUuid={active?.uuid} revision={approvalRevision} disabled={pending} />}
          {!redMode && processing && <ChatProcessing state={processing} />}
          {reply && !reply.finished && <article className="min-w-0 w-fit max-w-[95%] space-y-2 rounded-xl border border-border bg-card px-4 py-3 sm:max-w-[80%]">
            <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
              <Robot aria-hidden="true" className="size-4" />
              <span className="font-semibold">{t("assistant")}</span>
              <span>{t(reply.text || mode === "instant" ? "responding" : "thinking")}</span>
              <ChatGenerationTimer />
            </div>
            {reply.summary && <details open className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">{t("reasoningSummary")}</summary>
              <div className="mt-2"><ChatMarkdown content={reply.summary} firstName={firstName} activeToken={activeToken} /></div>
            </details>}
            {reply.text && <div className="text-sm"><ChatMarkdown content={reply.text} firstName={firstName} activeToken={activeToken} /></div>}
          </article>}
        </div>
      </div>

      <div data-chat-composer className="shrink-0 border-t border-border bg-background px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-6">
        <form onSubmit={submit} aria-busy={sending} className="mx-auto max-h-[55dvh] max-w-4xl overflow-y-auto rounded-xl border border-border bg-card p-2 shadow-sm sm:p-3"
          onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
          onDrop={event => { if (event.dataTransfer.files.length) { event.preventDefault(); addFiles(event.dataTransfer.files); } }}>
          {files.length > 0 && <div className="flex flex-wrap gap-2 px-1 pb-2">
            {files.map((file, index) => <div key={index} className="flex max-w-full items-center gap-2 rounded-md border border-border px-2 text-xs">
              <Paperclip aria-hidden="true" className="size-4 shrink-0" />
              <span className="truncate" title={file.name}>{file.name}</span>
              <Button size="icon" tone="ghost" className="size-7 p-0" disabled={pending} aria-label={t("removeFile", { name: file.name })}
                onClick={() => { requestUuid.current = null; setFiles(files.filter((_, position) => position !== index)); }}>
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>)}
          </div>}
          <textarea ref={composer} rows={2} maxLength={chatMessageLimit} value={draft} disabled={pending} aria-label={t("message")}
            placeholder={t("placeholder")} className="max-h-[22dvh] w-full resize-y rounded-md bg-transparent p-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onChange={event => { requestUuid.current = null; setDraft(event.target.value); }}
            onKeyDown={event => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }} />
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileInput} type="file" multiple hidden accept={Object.keys(chatAttachmentMimeTypes).filter(ext=>!redMode||ext!==".docx").join(",")}
              onChange={event => { addFiles(event.currentTarget.files); event.currentTarget.value = ""; }} />
            <Button size="sm" tone="main-outline" disabled={pending || files.length >= chatAttachmentCount}
              tooltip={t("attachmentHint")} onClick={() => fileInput.current?.click()}>
              <Paperclip className="size-4" aria-hidden="true" />{t("attach")}
            </Button>
            <div role="group" aria-label={t("mode")} className="flex flex-wrap gap-1">
              {(["instant", "thinking"] as const).map(value => {
                const Icon = value === "instant" ? LightningCharge : Stars;
                return <Button key={value} size="sm" tone={mode === value ? "primary" : "main-outline"} aria-pressed={mode === value}
                  disabled={pending} onClick={() => { requestUuid.current = null; setMode(value); }}>
                  <Icon className="size-4" aria-hidden="true" />{t(value)}
                </Button>;
              })}
            </div>
            <Button type="submit" size="sm" tone="primary" className="ml-auto" disabled={pending || (pdfCandidate!==null&&!pdfMessageUuid) || (!draft.trim() && files.length === 0)}>
              {sending ? <Throbber size="sm" label={t("responding")} /> : <><ArrowUp className="size-4" aria-hidden="true" />{t("send")}</>}
            </Button>
          </div>
          {error && !historyOpen && <p className="mt-2 text-sm text-error" role="alert">{t(`errors.${error}`)}</p>}
        </form>
        <div className="mx-auto flex max-w-4xl flex-wrap justify-center gap-x-3 gap-y-1 pt-2 text-center text-xs text-muted-foreground">
          <span>{t(redMode?"redNotice":"providerNotice")}</span>
          <span className="inline-flex items-center justify-center gap-1"><ExclamationCircle aria-hidden="true" className="size-3.5 shrink-0" />{t("aiCaution")}</span>
        </div>
      </div>
    </div>
    <PushAside data-chat-history open={historyOpen} triggerRef={historyTrigger} onClose={() => setHistoryOpen(false)} title={t("history")} icon={<ClockHistory aria-hidden="true" className="size-5 text-primary" />}>
      {historyContent}
    </PushAside>
    <PushAside data-chat-inspection open={inspectionOpen && anonymize} triggerRef={inspectionTrigger}
      onClose={() => {setInspectionOpen(false); setActiveToken(null);}} title={t("inspector.title")} icon={<ShieldLock aria-hidden="true" className="size-5 text-success" />}>
      <ChatRedactionInspector messages={messages} activeToken={activeToken} onSelect={selectToken} />
    </PushAside>
  </section>;
}
