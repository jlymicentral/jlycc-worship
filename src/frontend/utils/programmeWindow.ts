// Operator's floating programme window: which lineup entry an item is, which slides to show, and where the window sits.
import type { ProjectShowRef } from "../../types/Projects";
import type { LoadedProgramme } from "./programme";

/** Lineup position of a programme item, or -1. The lineup may have been edited since the programme was opened. */
export function programmeJumpIndex(
  loaded: Pick<
    LoadedProgramme,
    "items" | "projectToProgrammeIndex" | "showIdToProgrammeIndices"
  >,
  lineup: ProjectShowRef[],
  i: number,
): number {
  const item = loaded.items[i];
  if (!item) return -1;
  const id = Object.keys(loaded.showIdToProgrammeIndices).find((key) =>
    loaded.showIdToProgrammeIndices[key].includes(i),
  );
  const label = [item.time, item.title].filter(Boolean).join(" · ") || "Item"; // as matchProgrammeToLibrary names sections
  // an opened lineup keeps a section's time apart from its name
  const isSection = (entry: ProjectShowRef) =>
    entry.type === "section" &&
    (entry.name === label || `${entry.data?.time} ${entry.name}` === label);
  const is = (entry?: ProjectShowRef) =>
    !!entry &&
    (item.type === "song" ? !!id && entry.id === id : isSection(entry));

  const mapped = loaded.projectToProgrammeIndex.indexOf(i);
  return is(lineup[mapped]) ? mapped : lineup.findIndex(is);
}

/** The slide on screen and the next enabled one; nothing on screen: the next is the first. */
export function slidePair(
  ref: { data?: { disabled?: boolean } }[],
  live: number | null,
): { now: number | null; next: number | null } {
  const next = ref.findIndex(
    (slide, i) => i > (live ?? -1) && !slide.data?.disabled,
  );
  return {
    now: live !== null && ref[live] ? live : null,
    next: next < 0 ? null : next,
  };
}

export interface WindowBox {
  x: number;
  y: number;
  w: number;
  h: number;
  vw?: number; // viewport it was saved on
  vh?: number;
  open?: boolean;
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));

/**
 * By default left of the live column (Go Live, Previous, Next) and low enough to leave the Songs header free.
 * A saved place is kept; on another screen size it is also pushed off the live column.
 */
export function placeWindow(
  saved: Partial<WindowBox> | undefined,
  view: { width: number; height: number },
  rightColumn: number,
) {
  const free = Math.max(0, view.width - rightColumn);
  const has = typeof saved?.x === "number" && typeof saved.y === "number";
  const w = Math.min(saved?.w || 360, view.width);
  const h = Math.min(saved?.h || Math.min(560, view.height - 260), view.height);
  const sameScreen = saved?.vw === view.width && saved?.vh === view.height;
  const x = has ? saved!.x! : free - w - 12;
  const y = has ? saved!.y! : view.height - h - 48;
  return {
    x: clamp(x, (has && sameScreen ? view.width : free) - w),
    y: clamp(y, view.height - h),
    w,
    h,
  };
}
