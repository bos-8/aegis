import {useTranslations} from "next-intl";
import {ShieldLock} from "react-bootstrap-icons";
import type {ChatMessage} from "@/schemas/chat";
import {splitRedactionTokens} from "@/lib/chat-redaction-tokens";

export function RedactedText({content, activeToken}: {content: string; activeToken: string | null}) {
  return <>{splitRedactionTokens(content).map((part, index) => part.token
    ? <mark key={index} data-chat-token={part.token} data-selected={part.token === activeToken} className="chat-redaction-token">{part.text}</mark>
    : part.text)}</>;
}

export function ChatRedactionInspector({messages, activeToken, onSelect}: {
  messages: ChatMessage[]; activeToken: string | null; onSelect: (token: string, next?: boolean) => void;
}) {
  const t = useTranslations("chat.inspector");
  const rows = new Map<string, {values: Set<string>; count: number}>();
  for (const message of messages) {
    if (message.role !== "user") continue;
    for (const finding of message.redaction?.findings ?? []) {
      const row = rows.get(finding.token) ?? {values: new Set<string>(), count: 0};
      row.values.add(finding.value);
      row.count++;
      rows.set(finding.token, row);
    }
  }
  return <div data-chat-redaction-inspector className="space-y-4">
    <p className="text-xs leading-relaxed text-muted-foreground">{t("hint")}</p>
    {rows.size === 0 ? <p className="text-sm text-muted-foreground">{t("empty")}</p> :
      <ul className="space-y-2">{[...rows].map(([token, row]) => <li key={token}>
        <button type="button" data-redaction-entry={token}
          className={`grid w-full gap-2 rounded-lg border p-3 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-success ${activeToken === token ? "border-success bg-success/5" : "border-border hover:border-success"}`}
          onMouseEnter={() => onSelect(token)} onFocus={() => onSelect(token)} onClick={() => onSelect(token, true)}>
          <span className="flex items-center gap-2 font-mono text-xs font-semibold text-success"><ShieldLock aria-hidden="true" />{token}</span>
          {[...row.values].map(value => <span key={value} className="wrap-anywhere">{value}</span>)}
          <span className="text-xs text-muted-foreground">{t("occurrences", {count: row.count})}</span>
        </button>
      </li>)}</ul>}
    <p className="border-t border-border pt-3 text-xs text-muted-foreground">{t("localOnly")}</p>
  </div>;
}
