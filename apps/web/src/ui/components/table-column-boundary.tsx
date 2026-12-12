"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { Button, type TableTranslate } from "./table-controls";
import {
  useTableColumns,
  type ColumnProfile,
} from "./table-column-visibility";

/** One draggable prefix boundary per width range, sharing the stable column list. */
export function TableColumnBoundary({
  rows,
  translate: t,
  profile: profileKey,
}: {
  rows: RefObject<HTMLDivElement | null>;
  translate: TableTranslate;
  profile: ColumnProfile;
}) {
  const context = useTableColumns();
  const profile = context?.profiles.find((item) => item.key === profileKey);
  const handle = useRef<HTMLButtonElement>(null);
  const drag = useRef<{
    pointerId: number;
    cancel: () => void;
    cleanup: () => void;
  } | null>(null);
  useEffect(
    () => () => {
      drag.current?.cleanup();
      drag.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    if (drag.current) handle.current?.focus({ preventScroll: true });
  }, [profile?.count]);
  if (!context || !profile) return null;
  const names = {
    phone: "columnsPhone",
    tablet: "columnsTablet",
    desktop: "columnsDesktop",
    wide: "columnsWide",
  } as const;
  const label = t(names[profileKey]);
  const total = context.draftColumns.filter((column) => !column.pinned).length;
  return (
    <div
      data-column-boundary
      data-column-profile={profileKey}
      data-current={profile.active || undefined}
      className="ui-column-profile-boundary flex min-w-0 items-center gap-2 rounded px-1 py-1 text-[0.6875rem] text-muted-foreground"
    >
      <span className="min-w-3 flex-1 border-t border-dashed border-border" />
      <span className="shrink-0 font-semibold">{label}</span>
      {profile.active && (
        <span
          role="img"
          aria-label={t("columnsCurrentRange")}
          title={t("columnsCurrentRange")}
        >
          ●
        </span>
      )}
      <Button
        role="slider"
        size="icon"
        className="size-6 shrink-0 cursor-grab touch-none border-0 bg-transparent p-0 shadow-none hover:bg-transparent active:cursor-grabbing active:bg-transparent"
        aria-label={`${t("columnBoundary")}: ${label}`}
        aria-orientation="vertical"
        aria-valuemin={context.minimumVisibleCount}
        aria-valuemax={total}
        aria-valuenow={profile.count}
        tooltip={t("columnBoundaryHint")}
        tooltipPlacement="bottom"
        disabled={context.minimumVisibleCount === total}
        ref={handle}
        onPointerDown={(event) => {
          const capture = rows.current;
          if (
            !capture ||
            drag.current ||
            !event.isPrimary ||
            event.button !== 0
          )
            return;
          event.preventDefault();
          event.currentTarget.focus();
          const pointerId = event.pointerId;
          const restore = context.checkpoint();
          const anchors = Array.from(
            capture.querySelectorAll<HTMLElement>(
              "[data-column-settings]:not([data-column-pinned])",
            ),
          ).map((row) => {
            const bounds = row.getBoundingClientRect();
            return bounds.top + bounds.height / 2;
          });
          const move = (pointer: globalThis.PointerEvent) => {
            if (pointer.pointerId === pointerId)
              context.setProfileVisibleCount(
                profileKey,
                anchors.filter((anchor) => pointer.clientY > anchor).length,
              );
          };
          const cleanup = () => {
            capture.removeEventListener("pointermove", move);
            capture.removeEventListener("pointerup", end);
            capture.removeEventListener("pointercancel", cancel);
            capture.removeEventListener("lostpointercapture", cancel);
            window.removeEventListener("blur", cancel);
            if (capture.hasPointerCapture(pointerId))
              capture.releasePointerCapture(pointerId);
          };
          const finish = (cancelled: boolean) => {
            if (drag.current?.pointerId !== pointerId) return;
            drag.current = null;
            cleanup();
            if (cancelled) restore();
          };
          const cancel = (pointer?: Event) => {
            if (
              pointer instanceof globalThis.PointerEvent &&
              pointer.pointerId !== pointerId
            )
              return;
            finish(true);
          };
          const end = (pointer: globalThis.PointerEvent) => {
            if (pointer.pointerId === pointerId) finish(false);
          };
          // Capture on the stable list: moving the handle DOM node otherwise cancels capture.
          drag.current = { pointerId, cancel, cleanup };
          capture.addEventListener("pointermove", move);
          capture.addEventListener("pointerup", end);
          capture.addEventListener("pointercancel", cancel);
          capture.addEventListener("lostpointercapture", cancel);
          window.addEventListener("blur", cancel);
          capture.setPointerCapture(pointerId);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && drag.current) {
            event.preventDefault();
            event.stopPropagation();
            drag.current.cancel();
            return;
          }
          const next =
            event.key === "ArrowUp" || event.key === "ArrowLeft"
              ? profile.count - 1
              : event.key === "ArrowDown" || event.key === "ArrowRight"
                ? profile.count + 1
                : event.key === "Home"
                  ? context.minimumVisibleCount
                  : event.key === "End"
                    ? total
                    : undefined;
          if (next !== undefined) {
            event.preventDefault();
            context.setProfileVisibleCount(profileKey, next);
          }
        }}
      >
        <span
          aria-hidden="true"
          className="flex h-2.5 w-6 shrink-0 items-center justify-center rounded-[3px] border border-border bg-background px-1 py-px"
        >
          <span className="grid shrink-0 grid-cols-4 gap-x-[2px] gap-y-px">
            {Array.from({ length: 8 }, (_, index) => (
              <span key={index} className="size-[2px] bg-current" />
            ))}
          </span>
        </span>
      </Button>
      <span className="whitespace-nowrap" aria-hidden="true">
        {profile.count}/{total}
      </span>
      <Button
        size="sm"
        tone={profile.automatic ? "accent" : "main"}
        className="h-5 min-h-5 shrink-0 px-1.5 py-0 text-[11px] leading-none"
        aria-label={`${t("columnAuto")}: ${label}`}
        aria-pressed={profile.automatic}
        tooltip={t("columnsAutoHint")}
        tooltipPlacement="bottom"
        onClick={() => context.setProfileVisibleCount(profileKey, null)}
      >
        {t("columnsAuto")}
      </Button>
      <span className="min-w-3 flex-1 border-t border-dashed border-border" />
    </div>
  );
}
