"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { GripVertical } from "react-bootstrap-icons";
import { Button, type TableTranslate } from "./table-controls";
import {columnDragPreview} from "./table-column-drag-preview";
import { useTableColumns } from "./table-column-visibility";

export function TableColumnDragHandle({
  columnKey,
  label,
  rows,
  translate: t,
}: {
  columnKey: string;
  label: string;
  rows: RefObject<HTMLDivElement | null>;
  translate: TableTranslate;
}) {
  const context = useTableColumns();
  const handle = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const drag = useRef<{ cancel: () => void; cleanup: () => void } | null>(null);
  const [dragging, setDragging] = useState(false);
  const index = context?.draftColumns.findIndex(
    (column) => column.key === columnKey,
  );
  useEffect(() => () => drag.current?.cleanup(), []);
  useLayoutEffect(() => {
    if (drag.current || restoreFocus.current) {
      handle.current?.focus({ preventScroll: true });
      restoreFocus.current = false;
    }
  }, [index]);
  if (!context) return null;
  return (
    <Button
      ref={handle}
      size="icon"
      tone="main-outline"
      className="row-span-2 size-6 cursor-grab touch-none p-0 active:cursor-grabbing sm:row-span-1"
      aria-label={`${t("columnDrag")}: ${label}`}
      tooltip={t("columnDragHint")}
      tooltipPlacement="bottom"
      data-column-dragging={dragging || undefined}
      onPointerDown={(event) => {
        const capture = rows.current;
        if (!capture || drag.current || !event.isPrimary || event.button !== 0)
          return;
        event.preventDefault();
        const preview = columnDragPreview(event.currentTarget.closest<HTMLElement>("[data-column-settings]"), event.clientX, event.clientY);
        event.currentTarget.focus();
        const pointerId = event.pointerId;
        const restore = context.checkpoint();
        const scrollStart = window.scrollY;
        const anchors = Array.from(
          capture.querySelectorAll<HTMLElement>(
            "[data-column-settings]:not([data-column-pinned])",
          ),
        )
          .filter((row) => row.dataset.columnSettings !== columnKey)
          .map((row) => {
            const box = row.getBoundingClientRect();
            return box.top + box.height / 2;
          });
        const hiddenArea = () =>
          capture.querySelector<HTMLElement>("[data-hidden-columns-heading]");
        const inHiddenArea = (y: number) => {
          const heading = hiddenArea();
          return (
            !!heading &&
            y >= heading.getBoundingClientRect().top &&
            y <= capture.getBoundingClientRect().bottom
          );
        };
        const move = (pointer: globalThis.PointerEvent) => {
          if (pointer.pointerId !== pointerId) return;
          preview.move(pointer.clientX, pointer.clientY);
          if (inHiddenArea(pointer.clientY)) return;
          const y = pointer.clientY + window.scrollY - scrollStart;
          const destination = anchors.filter((anchor) => y > anchor).length;
          context.setColumnHidden(columnKey, false);
          context.moveTo(columnKey, destination);
        };
        const cleanup = () => {
          preview.cleanup();
          capture.removeEventListener("pointermove", move);
          capture.removeEventListener("pointerup", end);
          capture.removeEventListener("pointercancel", cancel);
          capture.removeEventListener("lostpointercapture", cancel);
          window.removeEventListener("blur", cancel);
          if (capture.hasPointerCapture(pointerId))
            capture.releasePointerCapture(pointerId);
        };
        const finish = (cancelled: boolean, hidden = false) => {
          if (!drag.current) return;
          drag.current = null;
          cleanup();
          setDragging(false);
          if (cancelled) {
            restoreFocus.current = true;
            restore();
          }
          if (!cancelled && hidden) context.setColumnHidden(columnKey, true);
          handle.current?.focus({ preventScroll: true });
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
          if (pointer.pointerId === pointerId)
            finish(false, inHiddenArea(pointer.clientY));
        };
        drag.current = { cancel, cleanup };
        setDragging(true);
        capture.addEventListener("pointermove", move);
        capture.addEventListener("pointerup", end);
        capture.addEventListener("pointercancel", cancel);
        capture.addEventListener("lostpointercapture", cancel);
        window.addEventListener("blur", cancel);
        // The list keeps capture when React moves the dragged row.
        capture.setPointerCapture(pointerId);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && drag.current) {
          event.preventDefault();
          event.stopPropagation();
          drag.current.cancel();
          return;
        }
        if (drag.current) return;
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          restoreFocus.current = true;
          if (
            event.key === "ArrowDown" &&
            index! >= context.maximumProfileCount - 1
          )
            context.setColumnHidden(columnKey, true);
          else {
            context.setColumnHidden(columnKey, false);
            context.moveTo(
              columnKey,
              index! + (event.key === "ArrowUp" ? -1 : 1),
            );
          }
          handle.current?.focus({ preventScroll: true });
        }
      }}
    >
      <GripVertical aria-hidden="true" className="size-3.5" />
    </Button>
  );
}
