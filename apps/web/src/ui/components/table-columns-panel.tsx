"use client";

import { useRef, type ReactNode, type RefObject } from "react";
import {
  ArrowCounterclockwise,
  CheckLg,
  ArrowUp,
  ArrowDown,
  ChevronUp,
  ChevronDown,
  Dash,
  Eye,
  EyeSlash,
  Lock,
  X,
} from "react-bootstrap-icons";
import { Button, type TableTranslate } from "./table-controls";
import {
  useTableColumns,
  type TableColumnDefinition,
} from "./table-column-visibility";
import { TableColumnBoundary } from "./table-column-boundary";
import { TableColumnDragHandle } from "./table-column-drag-handle";

const compactControl = "h-7 min-h-7 px-2 py-0 text-xs";
const iconControl = "size-7 p-0";
function ColumnRow({
  column,
  index,
  t,
  rows,
}: {
  column: TableColumnDefinition;
  index: number;
  t: TableTranslate;
  rows: RefObject<HTMLDivElement | null>;
}) {
  const context = useTableColumns();
  if (!context) return null;
  const sorted = column.key === context.draftSort?.key;
  const fixed = !!column.pinned;
  const visible = context.draftVisible[column.key];
  const neverVisible = !column.pinned && index >= context.maximumProfileCount;
  const VisibilityIcon = column.pinned ? Lock : visible ? Eye : EyeSlash;
  return (
    <>
      {column.pinned && (
        <p className="border-t border-border pt-2 text-[0.6875rem] text-muted-foreground">
          {t("columnPinned")}
        </p>
      )}
      <div
        data-column-settings={column.key}
        data-column-pinned={column.pinned || undefined}
        data-column-never-visible={neverVisible || undefined}
        data-column-preview={visible ? "visible" : "hidden"}
        className="ui-column-settings-row grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5 rounded px-1 py-0.5 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] [&:has([data-column-dragging])]:bg-accent/10"
      >
        {column.pinned ? (
          <span aria-hidden="true" className="size-7" />
        ) : (
          <TableColumnDragHandle
            columnKey={column.key}
            label={column.label}
            rows={rows}
            translate={t}
          />
        )}
        <div className="min-w-0 text-xs font-medium">
          {column.label}
          {(column.required || sorted) && !column.pinned && (
            <span className="block text-xs font-normal text-muted-foreground">
              {t(
                column.pinned
                  ? "columnPinned"
                  : column.required
                    ? "columnRequired"
                    : "columnSorted",
              )}
            </span>
          )}
        </div>
        <div className="col-start-3 row-start-1 flex min-w-15 justify-end gap-1 sm:col-start-5">
          {!column.pinned &&
            ([-1, 1] as const).map((direction) => {
              const neighbor = context.draftColumns[index + direction];
              const label = t(
                direction === -1 ? "columnMoveUp" : "columnMoveDown",
              );
              const Glyph = direction === -1 ? ArrowUp : ArrowDown;
              return (
                <Button
                  key={direction}
                  size="icon"
                  className={iconControl}
                  aria-label={`${label}: ${column.label}`}
                  tooltip={label}
                  tooltipPlacement="bottom"
                  disabled={!neighbor || !!neighbor.pinned}
                  onClick={() => context.move(column.key, direction)}
                >
                  <Glyph aria-hidden="true" className="size-3.5" />
                </Button>
              );
            })}
        </div>
        <div className="col-span-2 col-start-2 flex items-center justify-end gap-1.5 sm:col-start-3 sm:row-start-auto">
          <Button
            size="icon"
            className={iconControl}
            aria-label={t(visible ? "columnHide" : "columnShow")}
            tooltip={t(
              fixed
                ? column.pinned
                  ? "columnPinned"
                  : column.required
                    ? "columnRequired"
                    : "columnSorted"
                : visible
                  ? "columnHide"
                  : "columnShow",
            )}
            tooltipPlacement="bottom"
            aria-pressed={visible}
            disabled={fixed || (visible && context.visibleCount <= context.minimumVisibleCount)}
            onClick={() => context.setColumnVisible(column.key, !visible)}
          >
            <VisibilityIcon aria-hidden="true" className="size-3.5" />
          </Button>
          <div
            role="group"
            aria-label={`${t("sortBy")}: ${column.label}`}
            className="flex min-w-15 gap-1"
          >
            {column.sortable && context.sort ? (
              (["asc", "desc"] as const).map((direction) => {
                const label = t(
                  direction === "asc" ? "columnAscending" : "columnDescending",
                );
                const active =
                  sorted && context.draftSort?.direction === direction;
                const Glyph = direction === "asc" ? ChevronUp : ChevronDown;
                return (
                  <Button
                    key={direction}
                    size="icon"
                    tone={active ? "accent" : "main"}
                    className={iconControl}
                    aria-label={label}
                    aria-pressed={active}
                    tooltip={label}
                    tooltipPlacement="bottom"
                    onClick={() => context.setSort(column.key, direction)}
                  >
                    <Glyph aria-hidden="true" className="size-3.5" />
                  </Button>
                );
              })
            ) : (
              <Button
                size="icon"
                className={iconControl}
                disabled
                aria-label={t("columnNotSortable")}
                tooltip={t("columnNotSortable")}
                tooltipPlacement="bottom"
              >
                <Dash aria-hidden="true" className="size-3.5" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
export function TableColumnsPanel({
  translate: t,
  onClose,
}: {
  translate: TableTranslate;
  onClose?: () => void;
}) {
  const context = useTableColumns();
  const rows = useRef<HTMLDivElement>(null);
  if (!context?.draftColumns.length) return null;
  const columns = context.draftColumns.filter((column) => !column.pinned);
  if (!columns.length) return null;
  const items: ReactNode[] = [];
  for (let index = 0; index <= columns.length; index++) {
    for (const profile of context.profiles.filter(
      (item) => item.count === index,
    )) {
      items.push(
        <TableColumnBoundary
          key={`boundary-${profile.key}`}
          profile={profile.key}
          rows={rows}
          translate={t}
        />,
      );
    }
    if (index === context.maximumProfileCount) {
      items.push(
        <div
          key="hidden-columns-title"
          className="border-t border-border pt-2"
          data-hidden-columns-heading
        >
          <h3 className="text-xs font-semibold text-muted-foreground">
            {t("columnsNeverVisible")}
          </h3>
          <p className="text-[0.6875rem] text-muted-foreground">
            {t(
              context.maximumProfileCount ===
                context.draftColumns.filter((column) => !column.pinned).length
                ? "columnsNoneHidden"
                : "columnsNeverVisibleHint",
            )}
          </p>
        </div>,
      );
    }
    const column = columns[index];
    if (column)
      items.push(
        <ColumnRow
          key={column.key}
          column={column}
          index={index}
          t={t}
          rows={rows}
        />,
      );
  }
  items.push(
    <div
      key="hidden-drop-target"
      data-column-hidden-drop-target
      className="min-h-8 rounded border border-dashed border-border px-2 py-2 text-[0.6875rem] text-muted-foreground"
    >
      {t("columnsHiddenDrop")}
    </div>,
  );
  return (
    <div
      role="group"
      aria-label={t("columns")}
      className="ui-column-settings-panel border-t border-border bg-muted/20 px-3 py-2"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("columns")}
        </span>
        {onClose && (
          <Button
            size="icon"
            tone="danger-outline"
            className={iconControl}
            aria-label={t("closeColumns")}
            tooltip={t("closeColumns")}
            tooltipPlacement="bottom"
            onClick={onClose}
          >
            <X aria-hidden="true" className="size-3.5" />
          </Button>
        )}
      </div>
      <p className="mb-2 text-xs text-muted-foreground">{t("columnsHint")}</p>
      <div ref={rows} className="mt-3 grid gap-1.5">
        {items}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-border pt-2">
        <Button
          size="sm"
          className={compactControl}
          disabled={!context.customized}
          onClick={context.reset}
        >
          <ArrowCounterclockwise aria-hidden="true" className="size-3.5" />
          {t("columnsReset")}
        </Button>
        <div className="flex gap-1.5">
          <Button
            size="sm"
            tone="warning-outline"
            className={compactControl}
            onClick={() => {
              context.cancel();
              onClose?.();
            }}
          >
            <X aria-hidden="true" className="size-3.5" />
            {t("columnsCancel")}
          </Button>
          <Button
            size="sm"
            tone="success-outline"
            className={compactControl}
            disabled={!context.dirty}
            onClick={context.apply}
          >
            <CheckLg aria-hidden="true" className="size-3.5" />
            {t("columnsApply")}
          </Button>
        </div>
      </div>
    </div>
  );
}
