"use client";

import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import { tableMotion, tableStyles } from "./styles";
import { useTableColumns } from "./table-column-visibility";

function measureColumnWidths(table: HTMLTableElement) {
  const cells = Array.from(
    table.querySelectorAll<HTMLElement>("[data-column-key]"),
  );
  const originals = [table, ...cells].map(
    (element) => [element, element.style.cssText] as const,
  );
  try {
    table.style.width = "max-content";
    table.style.minWidth = "0";
    table.style.whiteSpace = "nowrap";
    for (const cell of cells) cell.style.display = "table-cell";
    return Object.fromEntries(
      Array.from(
        table.tHead?.querySelectorAll<HTMLElement>("[data-column-key]") ?? [],
      ).map((header) => [
        header.dataset.columnKey!,
        Math.ceil(header.getBoundingClientRect().width),
      ]),
    );
  } finally {
    for (const [element, style] of originals) element.style.cssText = style;
  }
}

/** Retain the previous table height while new rows arrive, then ease to their height. */
export function TableDataRegion({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const region = useRef<HTMLDivElement>(null);
  const reportLayout = useTableColumns()?.reportLayout;
  useLayoutEffect(() => {
    const element = region.current;
    const table = element?.querySelector("table");
    if (!element || !table) return;
    const measure = () => {
      const loading = !!table.querySelector('tbody[aria-busy="true"]');
      if (reportLayout && table.tHead && !loading) {
        const automatic = Object.fromEntries(
          Array.from(
            table.tHead.querySelectorAll<HTMLElement>("[data-column-key]"),
          ).map((header) => [
            header.dataset.columnKey!,
            getComputedStyle(header)
              .getPropertyValue("--ui-column-automatic-visible")
              .trim() !== "0",
          ]),
        );
        reportLayout({
          automatic,
          priorities: Object.fromEntries(
            Array.from(
              table.tHead.querySelectorAll<HTMLElement>("[data-column-key]"),
            ).map((header) => [
              header.dataset.columnKey!,
              Number(header.dataset.columnBasePriority ?? 0),
            ]),
          ),
          remSize:
            parseFloat(getComputedStyle(document.documentElement).fontSize) ||
            16,
          widths: measureColumnWidths(table),
          availableWidth: element.clientWidth,
        });
      }
      if (!loading) {
        const bodyHeight = Array.from(table.tBodies)
          .filter((body) => !body.hidden)
          .reduce(
            (height, body) => height + body.getBoundingClientRect().height,
            0,
          );
        if (bodyHeight > 0)
          element.style.setProperty(
            "--table-loading-height",
            `${bodyHeight}px`,
          );
      }
      const style = getComputedStyle(element);
      const borders =
        parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      const scrollbar = Math.max(
        0,
        element.offsetHeight - element.clientHeight - borders,
      );
      const height = `${Math.ceil(table.getBoundingClientRect().height + borders + scrollbar)}px`;
      if (element.style.height !== height) element.style.height = height;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    observer.observe(element);
    const mutations = new MutationObserver(measure);
    mutations.observe(table, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "hidden",
        "aria-busy",
        "data-column-visibility",
        "data-column-priority",
      ],
    });
    return () => {
      observer.disconnect();
      mutations.disconnect();
    };
  }, [reportLayout]);
  return (
    <div
      ref={region}
      role="region"
      aria-label={label}
      data-table-region
      tabIndex={0}
      className={tableStyles.region}
      style={
        {
          "--table-motion-duration": `${tableMotion.durationMs}ms`,
          "--table-motion-easing": tableMotion.easing,
          transitionDuration: `${tableMotion.durationMs}ms`,
          transitionTimingFunction: tableMotion.easing,
          containerName: "data-table",
          containerType: "inline-size",
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}
