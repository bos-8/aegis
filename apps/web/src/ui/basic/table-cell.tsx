"use client";
import { basicStyles, cx } from "./styles.ts";
import { useColumnVisibility } from "../components/table-column-visibility.tsx";
import type { ComponentPropsWithRef } from "react";

export function TableCell({
  className,
  actionColumn = false,
  priority,
  sorted = false,
  columnKey,
  ...props
}: ComponentPropsWithRef<"td"> & {
  actionColumn?: boolean;
  priority?: 0 | 1 | 2 | 3;
  sorted?: boolean;
  columnKey?: string;
}) {
  const visibility = useColumnVisibility(columnKey);
  return (
    <td
      {...props}
      data-column-key={columnKey}
      data-column-visibility={visibility}
      data-action-column={actionColumn || undefined}
      data-column-priority={actionColumn || sorted ? 0 : priority}
      className={cx(
        basicStyles.tableCell,
        actionColumn && basicStyles.tableActionColumn,
        className,
      )}
    />
  );
}
