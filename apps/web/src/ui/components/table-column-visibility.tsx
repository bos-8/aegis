"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";

export type TableColumnDefinition = {
  key: string;
  label: string;
  required?: boolean;
  sortable?: boolean;
  pinned?: "start" | "end";
};
export type TableColumnMode = "auto" | "show" | "hide";
export type TableColumnSort = {
  key: string;
  direction: "asc" | "desc";
  onChange: (key: string, direction: "asc" | "desc") => void;
};
export const columnProfiles = ["phone", "tablet", "desktop", "wide"] as const;
export type ColumnProfile = (typeof columnProfiles)[number];
const profileLimits = { phone: 0, tablet: 1, desktop: 2, wide: Infinity };
const profileForWidth = (layout: Layout | null): ColumnProfile => {
  const width = (layout?.availableWidth ?? Infinity) / (layout?.remSize ?? 16);
  return width <= 36
    ? "phone"
    : width <= 50
      ? "tablet"
      : width <= 70
        ? "desktop"
        : "wide";
};
type Settings = {
  order: string[];
  counts: Partial<Record<ColumnProfile, number | null>>;
  hidden: string[];
  selected: Partial<Record<ColumnProfile, string[]>>;
};
type SortValue = Pick<TableColumnSort, "key" | "direction">;
type Layout = {
  automatic: Record<string, boolean>;
  priorities: Record<string, number>;
  remSize: number;
  widths: Record<string, number>;
  availableWidth: number;
};
const emptySettings = (): Settings => ({ order: [], counts: {}, hidden: [], selected: {} });

function orderedColumns(
  columns: readonly TableColumnDefinition[],
  order: readonly string[],
  hidden: readonly string[] = [],
) {
  const keys = [...new Set([...order, ...columns.map((column) => column.key)])];
  const ordered = keys.flatMap((key) => {
    const column = columns.find((column) => column.key === key);
    return column ? [column] : [];
  });
  return [
    ...ordered.filter((column) => column.pinned === "start"),
    ...ordered.filter(
      (column) => !column.pinned && !hidden.includes(column.key),
    ),
    ...ordered.filter(
      (column) => !column.pinned && hidden.includes(column.key),
    ),
    ...ordered.filter((column) => column.pinned === "end"),
  ];
}
function visibility(
  columns: readonly TableColumnDefinition[],
  settings: Settings,
  sorted: string | undefined,
  layout: Layout | null,
  profile: ColumnProfile = profileForWidth(layout),
) {
  const movable = columns.filter(
    (column) => !column.pinned && !settings.hidden.includes(column.key),
  );
  const minimum = movable.length ? 1 : 0;
  const automaticCount = layout
    ? movable.filter(
        (column) =>
          column.required ||
          column.key === sorted ||
          (layout.priorities[column.key] ?? 0) <= profileLimits[profile],
      ).length
    : movable.length;
  const configuredCount = settings.counts[profile] ?? null;
  let count = Math.max(
    minimum,
    Math.min(movable.length, configuredCount ?? automaticCount),
  );
  if (
    configuredCount === null &&
    layout &&
    profile === profileForWidth(layout)
  ) {
    const pinnedWidth = columns
      .filter((column) => column.pinned)
      .reduce((width, column) => width + (layout.widths[column.key] ?? 0), 0);
    const fits = () =>
      pinnedWidth +
        movable
          .slice(0, count)
          .reduce(
            (width, column) => width + (layout.widths[column.key] ?? 0),
            0,
          ) <=
      layout.availableWidth;
    while (count > minimum && !fits()) count--;
  }
  const selection = settings.selected[profile];
  const selected = selection === undefined
    ? movable.slice(0, count)
    : movable.filter(column => selection.includes(column.key));
  // A global drag-to-hide must still leave one data column in every profile.
  if (!selected.length && movable.length) selected.push(movable[0]);
  return {
    minimum,
    count: selected.length,
    visible: Object.fromEntries(
      columns.map(column => [
        column.key,
        !!column.pinned || selected.some(item => item.key === column.key),
      ]),
    ),
  };
}
const ColumnContext = createContext<{
  originalColumns: readonly TableColumnDefinition[];
  columns: readonly TableColumnDefinition[];
  draftColumns: readonly TableColumnDefinition[];
  sortedColumn?: string;
  draftSort?: SortValue;
  sort?: TableColumnSort;
  visible: Record<string, boolean>;
  measured: boolean;
  draftVisible: Record<string, boolean>;
  visibleCount: number;
  minimumVisibleCount: number;
  automatic: boolean;
  hiddenKeys: readonly string[];
  setColumnHidden: (key: string, hidden: boolean) => void;
  setColumnVisible: (key: string, visible: boolean) => void;
  checkpoint: () => () => void;
  profiles: {
    key: ColumnProfile;
    count: number;
    automatic: boolean;
    active: boolean;
  }[];
  maximumProfileCount: number;
  setProfileVisibleCount: (
    profile: ColumnProfile,
    count: number | null,
  ) => void;
  setSort: (key: string, direction: "asc" | "desc") => void;
  setVisibleCount: (count: number | null) => void;
  move: (key: string, direction: -1 | 1) => void;
  moveTo: (key: string, destination: number) => void;
  customized: boolean;
  dirty: boolean;
  begin: () => void;
  cancel: () => void;
  apply: () => void;
  reset: () => void;
  reportLayout: (layout: Layout) => void;
} | null>(null);

export function TableColumnProvider({
  columns,
  sortedColumn,
  sort,
  children,
}: {
  columns: readonly TableColumnDefinition[];
  sortedColumn?: string;
  sort?: TableColumnSort;
  children: ReactNode;
}) {
  const [settings, setSettings] = useState<Settings>(emptySettings);
  const [draft, setDraft] = useState<Settings>(emptySettings);
  const [draftSort, setDraftSort] = useState<SortValue>();
  const [editing, setEditing] = useState(false);
  const [layout, setLayout] = useState<Layout | null>(null);
  const reportLayout = useCallback(
    (next: Layout) =>
      setLayout((current) => {
        const keys = Object.keys(next.automatic);
        return current &&
          current.availableWidth === next.availableWidth &&
          current.remSize === next.remSize &&
          keys.length === Object.keys(current.automatic).length &&
          keys.every(
            (key) =>
              current.automatic[key] === next.automatic[key] &&
              current.widths[key] === next.widths[key] &&
              current.priorities[key] === next.priorities[key],
          )
          ? current
          : next;
      }),
    [],
  );
  const ordered = orderedColumns(columns, settings.order, settings.hidden);
  const candidate = editing ? draft : settings;
  const candidateColumns = orderedColumns(
    columns,
    candidate.order,
    candidate.hidden,
  );
  const activeSort = sort?.key ?? sortedColumn;
  const candidateSort = editing ? (draftSort ?? sort) : sort;
  const actual = visibility(ordered, settings, activeSort, layout);
  const preview = visibility(
    candidateColumns,
    candidate,
    candidateSort?.key ?? activeSort,
    layout,
  );
  const activeProfile = profileForWidth(layout);
  const profiles = columnProfiles.map((key) => ({
    key,
    count: visibility(
      candidateColumns,
      candidate,
      candidateSort?.key ?? activeSort,
      layout,
      key,
    ).count,
    automatic: candidate.counts[key] == null && candidate.selected[key] === undefined,
    active: key === activeProfile,
  }));
  const setProfileVisibleCount = (
    profile: ColumnProfile,
    count: number | null,
  ) => {
    if (
      !editing ||
      !columnProfiles.includes(profile) ||
      (count !== null && !Number.isFinite(count))
    )
      return;
    setDraft((current) => {
      const available = columns.filter((column) => !column.pinned).length;
      const limit =
        count === null
          ? null
          : Math.max(available ? 1 : 0, Math.min(available, Math.round(count)));
      const order = orderedColumns(columns, current.order, current.hidden).filter(column => !column.pinned).map(
        (column) => column.key,
      );
      const hidden =
        limit === null
          ? current.hidden
          : current.hidden.filter((key) => order.indexOf(key) >= limit);
      return {
        ...current,
        order,
        hidden,
        counts: { ...current.counts, [profile]: limit },
        selected: { ...current.selected, [profile]: undefined },
      };
    });
  };
  const setColumnHidden = (key: string, hidden: boolean) => {
    if (
      !editing ||
      !columns.some((column) => column.key === key && !column.pinned)
    )
      return;
    setDraft((current) => {
      if (hidden === current.hidden.includes(key)) return current;
      if (
        hidden &&
        columns.filter(
          (column) => !column.pinned && !current.hidden.includes(column.key),
        ).length <= 1
      )
        return current;
      return {
        ...current,
        hidden: hidden
          ? [...new Set([...current.hidden, key])]
          : current.hidden.filter((value) => value !== key),
      };
    });
  };
  const setColumnVisible = (key: string, visible: boolean) => {
    if (!editing || !columns.some(column => column.key === key && !column.pinned)) return;
    setDraft(current => {
      const currentColumns = orderedColumns(columns, current.order, current.hidden);
      const currentVisibility = visibility(currentColumns, current, candidateSort?.key ?? activeSort, layout);
      if (!visible && currentVisibility.visible[key] && currentVisibility.count <= 1) return current;
      const selected = currentColumns
        .filter(column => !column.pinned && (column.key === key ? visible : currentVisibility.visible[column.key]))
        .map(column => column.key);
      return {
        ...current,
        hidden: visible ? current.hidden.filter(value => value !== key) : current.hidden,
        selected: { ...current.selected, [activeProfile]: selected },
      };
    });
  };
  const dirty =
    columnProfiles.some(key => JSON.stringify(candidate.selected[key]) !== JSON.stringify(settings.selected[key])) ||
    candidate.hidden.length !== settings.hidden.length ||
    candidate.hidden.some((key) => !settings.hidden.includes(key)) ||
    columnProfiles.some(
      (key) =>
        (candidate.counts[key] ?? null) !== (settings.counts[key] ?? null),
    ) ||
    candidateColumns.some(
      (column, index) => column.key !== ordered[index]?.key,
    ) ||
    candidateSort?.key !== sort?.key ||
    candidateSort?.direction !== sort?.direction;
  const begin = () => {
    setDraft({
      ...settings,
      order: [...settings.order],
      counts: { ...settings.counts },
      selected: { ...settings.selected },
      hidden: [...settings.hidden],
    });
    setDraftSort(undefined);
    setEditing(true);
  };
  const reorder = (key: string, target: (index: number) => number) => {
    if (!editing) return;
    setDraft((current) => {
      const next = orderedColumns(columns, current.order, current.hidden).filter(column => column.pinned !== "start");
      const index = next.findIndex((column) => column.key === key);
      const destination = target(index);
      if (
        index < 0 ||
        !Number.isInteger(destination) ||
        !next[destination] ||
        next[index].pinned ||
        next[destination].pinned ||
        index === destination
      )
        return current;
      const [column] = next.splice(index, 1);
      next.splice(destination, 0, column);
      return { ...current, order: next.map((item) => item.key) };
    });
  };
  return (
    <ColumnContext
      value={{
        originalColumns: columns,
        columns: ordered,
        draftColumns: candidateColumns.filter(column => column.pinned !== "start"),
        sortedColumn: activeSort,
        sort,
        draftSort: candidateSort,
        visible: actual.visible,
        measured: layout !== null,
        draftVisible: preview.visible,
        visibleCount: preview.count,
        minimumVisibleCount: preview.minimum,
        automatic: candidate.counts[activeProfile] == null && candidate.selected[activeProfile] === undefined,
        hiddenKeys: candidate.hidden,
        setColumnHidden,
        setColumnVisible,
        checkpoint: () => {
          const previous = draft;
          return () => setDraft(previous);
        },
        profiles,
        maximumProfileCount: Math.max(
          0, ...candidateColumns.filter(column => !column.pinned).map((column, index) =>
            columnProfiles.some(profile => visibility(candidateColumns, candidate, candidateSort?.key ?? activeSort, layout, profile).visible[column.key]) ? index + 1 : 0),
        ),
        setProfileVisibleCount,
        reportLayout,
        dirty,
        begin,
        cancel: () => {
          setEditing(false);
        },
        apply: () => {
          if (!editing) return;
          setSettings({
            ...draft,
            order: [...draft.order],
            counts: { ...draft.counts },
            selected: { ...draft.selected },
            hidden: [...draft.hidden],
          });
          if (
            draftSort &&
            (draftSort.key !== sort?.key ||
              draftSort.direction !== sort?.direction) &&
            columns.some(
              (column) => column.key === draftSort.key && column.sortable,
            )
          )
            sort?.onChange(draftSort.key, draftSort.direction);
          setDraftSort(undefined);
        },
        setSort: (key, direction) => {
          if (
            !editing ||
            !columns.some((column) => column.key === key && column.sortable) ||
            (direction !== "asc" && direction !== "desc")
          )
            return;
          setDraftSort({ key, direction });
        },
        setVisibleCount: (count) =>
          setProfileVisibleCount(activeProfile, count),
        move: (key, direction) => {
          if (direction === -1 || direction === 1)
            reorder(key, (index) => index + direction);
        },
        moveTo: (key, destination) => reorder(key, () => destination),
        customized:
          candidate.hidden.length > 0 ||
          columnProfiles.some((key) => candidate.counts[key] != null || candidate.selected[key] !== undefined) ||
          candidateColumns.some(
            (column, index) => column.key !== columns[index]?.key,
          ),
        reset: () => {
          const initial = emptySettings();
          setSettings(initial);
          setDraft(initial);
          setDraftSort(undefined);
        },
      }}
    >
      {children}
    </ColumnContext>
  );
}
export function useTableColumns() {
  return useContext(ColumnContext);
}
export function useColumnVisibility(key?: string): TableColumnMode | undefined {
  const context = useTableColumns();
  if (!key || !context || !context.columns.some((column) => column.key === key))
    return undefined;
  if (!context.measured)
    return key === context.sortedColumn ||
      context.columns.some(
        (column) => column.key === key && (column.required || column.pinned),
      )
      ? "show"
      : "auto";
  return context.visible[key] ? "show" : "hide";
}
