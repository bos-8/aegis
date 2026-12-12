"use client";
import { basicStyles, cx } from "./styles.ts";
import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  type ComponentPropsWithRef,
  type ReactElement,
  type ReactNode,
} from "react";
import { useTableColumns } from "../components/table-column-visibility.tsx";

function flattenCells(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment
      ? flattenCells(child.props.children)
      : [child],
  );
}

export function TableRow({
  className,
  children,
  ...props
}: ComponentPropsWithRef<"tr">) {
  const context = useTableColumns();
  const original = flattenCells(children);
  const cells = context && original.length === context.originalColumns.length && original.every(cell => isValidElement<{colSpan?: number}>(cell) && !cell.props.colSpan)
    ? original.map((cell, index) => {
      const column = context.originalColumns[index];
      const dataIndex = context.originalColumns.filter(item => !item.pinned).findIndex(item => item.key === column.key);
      return cloneElement(cell as ReactElement<{columnKey?: string; priority?: number}>, {
        columnKey: column.key,
        priority: column.pinned || dataIndex === 0 ? 0 : dataIndex < 3 ? 1 : dataIndex < 5 ? 2 : 3,
      });
    }) : original;
  const positions = new Map(
    context?.columns.map((column, index) => [column.key, index]),
  );
  // Leave message, loading and unrelated rows intact; reorder actual table cells together.
  const reorder =
    positions.size > 0 &&
    cells.every(
      (cell) =>
        isValidElement<{ columnKey?: string }>(cell) &&
        typeof cell.props.columnKey === "string" &&
        positions.has(cell.props.columnKey),
    );
  const content = reorder
    ? cells
        .map((cell) => {
          const element = cell as ReactElement<{ columnKey: string }>;
          return cloneElement(element, { key: element.props.columnKey });
        })
        .sort(
          (left, right) =>
            positions.get(left.props.columnKey)! -
            positions.get(right.props.columnKey)!,
        )
    : children;
  return (
    <tr {...props} className={cx(basicStyles.tableRow, className)}>
      {content}
    </tr>
  );
}
