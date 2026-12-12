import {useTranslations} from "next-intl";
import {CheckCircleFill, DashCircle, ExclamationCircle} from "react-bootstrap-icons";
import {chatProcessingStages, type ChatProcessingStage} from "@/schemas/chat";
import {Throbber} from "@/ui/basic";

export type ProcessingState = {
  anonymize: boolean;
  stages: Record<ChatProcessingStage, "pending" | "running" | "complete" | "skipped" | "failed">;
};

export function ChatProcessing({state}: {state: ProcessingState}) {
  const t = useTranslations("chat.processing");
  return <section aria-label={t("title")} className="w-full rounded-lg border border-border bg-card px-4 py-3" data-chat-processing>
    <p className="mb-2 text-xs font-semibold">{t("title")}</p>
    <ol className="grid gap-2 text-xs sm:grid-cols-2" aria-live="polite" aria-atomic="true">
      {chatProcessingStages.map((stage, index) => {
        const status = state.stages[stage];
        const label = t(stage === "input" && !state.anonymize ? "inputWithoutPii" : stage);
        return <li key={stage} data-processing-stage={stage} data-status={status} className="flex min-w-0 items-center gap-2">
          {status === "running" ? <Throbber size="sm" label={t("running")} /> :
            status === "complete" ? <CheckCircleFill aria-hidden="true" className="size-4 shrink-0 text-success" /> :
              status === "failed" ? <ExclamationCircle aria-hidden="true" className="size-4 shrink-0 text-error" /> :
                <DashCircle aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
          <span className={status === "failed" ? "text-error" : status === "pending" || status === "skipped" ? "text-muted-foreground" : ""}>
            {index + 1}. {label}<span className="sr-only"> — {t(status)}</span>
          </span>
        </li>;
      })}
    </ol>
  </section>;
}
