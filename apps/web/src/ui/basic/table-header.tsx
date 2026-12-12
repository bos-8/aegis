"use client";
import {basicStyles, cx} from "./styles.ts";
import {useColumnVisibility} from "../components/table-column-visibility.tsx";
import type {ComponentPropsWithRef} from "react";
export function TableHeader({scope = "col", className, actionColumn = false, columnKey, priority, ...props}: ComponentPropsWithRef<"th"> & {actionColumn?: boolean; columnKey?: string; priority?: 0|1|2|3}) {
  const visibility = useColumnVisibility(columnKey);
  return <th {...props} scope={scope} data-column-key={columnKey} data-column-base-priority={actionColumn ? 0 : priority ?? 0}
    data-column-priority={actionColumn || props["aria-sort"] && props["aria-sort"] !== "none" ? 0 : priority}
    data-column-visibility={visibility} data-action-column={actionColumn || undefined}
    className={cx(basicStyles.tableHeader, actionColumn && basicStyles.tableActionColumn, className)} />;
}
