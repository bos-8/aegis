"use client";
import {useEffect, useState} from "react";
import {useTranslations} from "next-intl";
import {Button} from "@/ui/basic";
import {API_ROUTES} from "@/config/api-routes";
import type {AgentProposal} from "@/schemas/agent-tools";

export function AgentApprovals({conversationUuid, revision, disabled}: {conversationUuid?: string; revision: number; disabled: boolean}) {
  const t = useTranslations("chat.approvals");
  const [proposals, setProposals] = useState<AgentProposal[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<"applied" | "rejected" | "failed" | null>(null);
  useEffect(() => {
    if (!conversationUuid) return;
    const controller = new AbortController();
    void fetch(`${API_ROUTES.agentApprovals}?conversationUuid=${encodeURIComponent(conversationUuid)}`, {signal: controller.signal, cache: "no-store"})
      .then(async response => {
        if (!response.ok) throw new Error();
        const body = await response.json() as {status: string; proposals: AgentProposal[]};
        if (body.status !== "ok" || !Array.isArray(body.proposals)) throw new Error();
        setProposals(body.proposals);
      }).catch(() => {if (!controller.signal.aborted) setStatus("failed");});
    return () => controller.abort();
  }, [conversationUuid, revision, refresh]);
  async function decide(uuid: string, decision: "approve" | "reject") {
    setPending(true); setStatus(null);
    try {
      const response = await fetch(API_ROUTES.agentApprovals, {method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({uuid, decision, conversationUuid}), signal: AbortSignal.timeout(60000)});
      const result = await response.json() as {status: string};
      if (!response.ok || !["applied", "rejected"].includes(result.status)) throw new Error();
      setStatus(result.status as "applied" | "rejected"); setRefresh(value => value + 1);
    } catch {setStatus("failed");} finally {setPending(false);}
  }
  if (!conversationUuid) return null;
  return <section className="space-y-3" aria-label={t("title")}>
    {status && <p role="status" className="text-sm">{t(status)}</p>}
    {proposals.map(proposal => <article key={proposal.uuid} data-agent-approval={proposal.uuid} className="space-y-2 rounded-lg border border-border bg-card p-3">
      <h3 className="font-semibold">{t("title")}: {proposal.tool}</h3>
      <p className="text-sm">{t("review")}</p>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify({change: proposal.arguments, target: proposal.snapshot}, null, 2)}</pre>
      <p className="text-xs text-muted-foreground">{t("expires")}: {proposal.expiresAt}</p>
      <div className="flex gap-2">
        <Button size="sm" tone="primary" disabled={disabled || pending} onClick={() => decide(proposal.uuid, "approve")}>{t("approve")}</Button>
        <Button size="sm" disabled={disabled || pending} onClick={() => decide(proposal.uuid, "reject")}>{t("reject")}</Button>
      </div>
    </article>)}
  </section>;
}
