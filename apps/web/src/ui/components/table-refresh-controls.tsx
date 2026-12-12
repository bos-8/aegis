"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowClockwise, ArrowRepeat } from "react-bootstrap-icons";
import { Button, Tooltip, type TableTranslate } from "./table-controls";
import {useLocale, useTranslations} from "next-intl";
import { useLongPress } from "./use-long-press";

function RefreshControls({
  pending,
  lastSuccessfulAt,
  onRefresh,
  locale,
  translate: t,
  defaultAutomatic = false,
  intervalMs = 30_000,
}: {
  defaultAutomatic?: boolean;
  intervalMs?: number;
  pending: boolean;
  lastSuccessfulAt: number | null;
  onRefresh: () => void;
  locale: string;
  translate: TableTranslate;
}) {
  const [automatic, setAutomatic] = useState(defaultAutomatic);
  const instructionsId = useId();
  const { pressing, cancel, ...pressHandlers } = useLongPress({
    disabled: pending,
    delayMs: 1500,
    onHold: () => setAutomatic((value) => !value),
    onClick: onRefresh,
  });
  const [now, setNow] = useState(Date.now);
  const refreshState = useRef({ pending, onRefresh });
  useLayoutEffect(() => {
    refreshState.current = { pending, onRefresh };
  }, [pending, onRefresh]);
  useEffect(() => {
    if (!automatic) return;
    const refresh = () => {
      const current = refreshState.current;
      if (!current.pending && document.visibilityState === "visible")
        current.onRefresh();
    };
    const timer = setInterval(refresh, intervalMs);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [automatic, intervalMs]);
  useEffect(() => {
    if (lastSuccessfulAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [lastSuccessfulAt]);
  const seconds = Math.max(
    0,
    Math.floor((now - (lastSuccessfulAt ?? now)) / 1000),
  );
  const unit =
    seconds >= 86400
      ? "day"
      : seconds >= 3600
        ? "hour"
        : seconds >= 60
          ? "minute"
          : "second";
  const divisor = { day: 86400, hour: 3600, minute: 60, second: 1 }[unit];
  const elapsed = new Intl.RelativeTimeFormat(locale, {
    style: "short",
    numeric: "always",
  }).format(-Math.floor(seconds / divisor), unit);
  const stale = lastSuccessfulAt !== null && seconds >= 300;
  const age = `${Math.floor(seconds / divisor)}${unit === "minute" ? "′" : unit === "hour" ? "h" : unit === "day" ? "d" : "″"}`;
  const description =
    lastSuccessfulAt === null
      ? t("neverSynced")
      : `${t("lastSync", { time: elapsed })}. ${new Date(lastSuccessfulAt).toLocaleString(locale)}${stale ? `. ${t("staleData")}` : ""}`;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
      <span
        className="relative inline-flex"
        data-last-sync={lastSuccessfulAt ?? undefined}
        data-sync-stale={stale}
      >
        <Button
          {...pressHandlers}
          data-table-refresh
          data-auto-refresh={automatic}
          aria-pressed={automatic}
          data-holding={pressing}
          size="icon"
          tone={automatic ? "accent" : "main"}
          className="ui-refresh-button relative size-7 p-0"
          aria-label={t("refresh")}
          aria-describedby={instructionsId}
          aria-keyshortcuts="Shift+Enter"
          tooltip={t(automatic ? "refreshHoldDisable" : "refreshHoldEnable")}
          tooltipPlacement="bottom"
          disabled={pending}
          aria-busy={pending || undefined}
          onKeyDown={(event) => {
            if (event.key === "Enter" && event.shiftKey) {
              event.preventDefault();
              if (!event.repeat && !pending) {
                cancel();
                setAutomatic((value) => !value);
              }
            }
          }}
        >
          {automatic ? (
            <ArrowRepeat
              aria-hidden="true"
              className="ui-auto-refresh-icon size-3.5"
              data-active
              data-refresh-icon
              data-pending={pending}
            />
          ) : (
            <ArrowClockwise
              aria-hidden="true"
              className="size-3.5"
              data-refresh-icon
              data-pending={pending}
            />
          )}
          {pressing && (
            <svg
              aria-hidden="true"
              className="ui-refresh-hold-progress"
              viewBox="0 0 32 32"
            >
              <circle cx="16" cy="16" r="14" pathLength="1" />
            </svg>
          )}
        </Button>
        <span id={instructionsId} className="sr-only">
          {t(automatic ? "refreshAutoEnabled" : "refreshAutoDisabled")}{" "}
          {t("refreshKeyboard")}
        </span>
        {lastSuccessfulAt !== null && seconds >= 60 && (
          <Tooltip
            content={description}
            placement="bottom"
            className="ui-table-sync-age-anchor"
          >
            <span
              className="ui-table-sync-age"
              data-sync-age
              data-stale={stale}
              tabIndex={0}
            >
              <span className="sr-only">
                {t("lastSync", { time: elapsed })}:{" "}
              </span>
              {age}
            </span>
          </Tooltip>
        )}
      </span>
    </div>
  );
}

export function TableRefreshControls(props: {defaultAutomatic?: boolean; intervalMs?: number; pending: boolean; lastSuccessfulAt: number | null; onRefresh: () => void}) {
  const locale = useLocale();
  const translate = useTranslations("common.table");
  return <RefreshControls {...props} locale={locale} translate={translate} />;
}
