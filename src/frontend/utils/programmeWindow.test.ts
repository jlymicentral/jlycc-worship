import { describe, expect, it } from "vitest";
import { matchProgrammeToLibrary, type ProgrammeItem } from "./programme";
import { placeWindow, programmeJumpIndex, slidePair } from "./programmeWindow";

const item = (
  title: string,
  type: "song" | "other",
  time = "10:00",
): ProgrammeItem => ({ time, title, type, leader: "Ana" });
const items = [
  item("Prayer", "other"),
  item("Grace", "song"),
  item("Unknown", "song"),
  item("Preaching", "other", "10:30"),
  item("Grace", "song"),
];
const library = {
  g: {
    name: "Grace",
    category: "song",
    timestamps: { created: 0, modified: null, used: null },
  },
};
let n = 0;
const matched = matchProgrammeToLibrary(
  { id: "p", date: "", title: "S", items },
  library,
  () => `s${++n}`,
);
const loaded = {
  items,
  projectToProgrammeIndex: matched.projectToProgrammeIndex,
  showIdToProgrammeIndices: matched.showIdToProgrammeIndices,
};
const lineup = matched.projectShows;

describe("programme window", () => {
  it("jumps to the lineup entry of each item, keeping non-song items", () => {
    expect(items.map((_, i) => programmeJumpIndex(loaded, lineup, i))).toEqual([
      0, 1, -1, 2, 3,
    ]);
  });

  it("finds a section after the lineup moved its time out of the name", () => {
    const opened = lineup.map((e) =>
      e.type === "section"
        ? {
            ...e,
            name: e.name!.replace(/^\d\d:\d\d /, ""),
            data: { time: e.name!.slice(0, 5) },
          }
        : e,
    );
    expect(items.map((_, i) => programmeJumpIndex(loaded, opened, i))).toEqual([
      0, 1, -1, 2, 3,
    ]);
  });

  it("still finds the right entry after the lineup is reordered or trimmed", () => {
    const moved = [lineup[2], lineup[1], lineup[0]]; // Preaching, Grace, Prayer
    expect(programmeJumpIndex(loaded, moved, 0)).toBe(2);
    expect(programmeJumpIndex(loaded, moved, 3)).toBe(0);
    expect(programmeJumpIndex(loaded, moved, 4)).toBe(1);
    expect(programmeJumpIndex(loaded, [], 0)).toBe(-1);
  });

  it("pairs the live slide with the next enabled one", () => {
    const ref = [{}, { data: { disabled: true } }, {}, {}];
    expect(slidePair(ref, 0)).toEqual({ now: 0, next: 2 });
    expect(slidePair(ref, 3)).toEqual({ now: 3, next: null });
    expect(slidePair(ref, null)).toEqual({ now: null, next: 0 });
    expect(slidePair([], null)).toEqual({ now: null, next: null });
  });

  it("opens left of the live column by default, on screen at both sizes", () => {
    for (const [width, height] of [
      [1920, 1040],
      [1366, 768],
    ]) {
      const box = placeWindow(undefined, { width, height }, 420);
      expect(box.x + box.w).toBeLessThanOrEqual(width - 420);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.h).toBeLessThanOrEqual(height);
    }
  });

  it("keeps a saved box, and pulls it on screen and off the live column on a smaller screen", () => {
    const saved = { x: 1500, y: 600, w: 400, h: 420, vw: 1920, vh: 1040 };
    expect(
      placeWindow(saved, { width: 1920, height: 1040 }, 420),
    ).toMatchObject({ x: 1500, y: 600, w: 400, h: 420 });
    const small = placeWindow(saved, { width: 1366, height: 768 }, 420);
    expect(small.x + small.w).toBeLessThanOrEqual(1366 - 420);
    expect(small.y + small.h).toBeLessThanOrEqual(768);
    expect(
      placeWindow(
        { ...saved, x: -50, y: -20, w: 9000, h: 9000 },
        { width: 1920, height: 1040 },
        420,
      ),
    ).toMatchObject({ x: 0, y: 0, w: 1920, h: 1040 });
  });
});
