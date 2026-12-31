import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseReleaseNotes } from "../../electron/updateLogic";
import { accessibleName, mouseUsed, pressesFocusedButton } from "./ariaLabels";
import { helpSections, searchHelp } from "./helpContent";

const TAGALOG =
  /\b(Gumawa|kanta|Paano|gamitin|Buksan|Isara|Hanapin|Piliin|Pindutin|Walang)\b/;
const read = (path: string) => readFileSync(path, "utf8");

describe("release notes", () => {
  it("never shows tags, links or changelog noise", () => {
    const html = `<h2>What's Changed</h2><ul><li>Faster search by <a class="user-mention" href="https://github.com/x">@x</a> in <a href="https://github.com/o/r/pull/1">#1</a></li><li>See https://example.com/notes</li></ul><p><strong>Full Changelog</strong>: <a href="https://github.com/o/r/compare/v1...v2"><tt>v1...v2</tt></a></p>`;
    expect(parseReleaseNotes(html)).toEqual(["Faster search", "See"]);
  });

  it("ships plain English notes for installed apps (latest.yml)", () => {
    expect(read("config/building/electron-builder.yaml")).toContain(
      "releaseNotesFile: config/building/release-notes.md",
    );
    const raw = read("config/building/release-notes.md");
    const lines = raw.trim().split("\n");
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(lines.length).toBeLessThanOrEqual(5);
    expect(raw).not.toMatch(/<[a-z/]|https?:|[^\x20-\x7e\n]/i);
    expect(raw).not.toMatch(TAGALOG);
    // what an already installed 0.8.2 shows: its parser only strips the list marks
    expect(parseReleaseNotes(raw)).toEqual(
      lines.map((l) => l.replace(/^- /, "")),
    );
  });
});

describe("help guide", () => {
  it("covers every feature, in English", () => {
    const text = JSON.stringify(helpSections);
    for (const word of [
      "Show",
      "Songs",
      "Scripture",
      "Media",
      "Share to Band",
      "Open programme",
      "Programme window",
      "Auto Fire",
      "Go Live",
      "Update",
      "Settings",
    ])
      expect(text).toContain(word);
    expect(text).not.toMatch(TAGALOG);
    expect(
      helpSections.every((s) => s.steps.length >= 2 && s.steps.length <= 6),
    ).toBe(true);
  });

  it("searches titles and steps", () => {
    expect(searchHelp("")).toHaveLength(helpSections.length);
    expect(searchHelp("auto fire").length).toBeGreaterThan(0);
    expect(searchHelp("zzzz")).toEqual([]);
  });
});

describe("names for icon-only buttons", () => {
  const button = (attrs: Record<string, string>, text = "") => ({
    textContent: text,
    getAttribute: (n: string) => attrs[n] ?? null,
  });

  it("uses the tooltip only when there is no other name", () => {
    expect(accessibleName(button({ "data-title": "Undo" }))).toBe("Undo");
    expect(accessibleName(button({ "data-title": "Undo" }, "Undo"))).toBeNull();
    expect(
      accessibleName(button({ "data-title": "Undo", "aria-label": "Back" })),
    ).toBeNull();
    expect(
      accessibleName(button({ "data-title": "Undo", title: "Back" })),
    ).toBeNull();
    expect(accessibleName(button({}))).toBeNull();
    // one it set itself is kept up to date
    expect(
      accessibleName(
        button({
          "data-title": "Redo",
          "aria-label": "Undo",
          "data-autolabel": "",
        }),
      ),
    ).toBe("Redo");
  });
});

describe("keyboard", () => {
    it("Enter and Space press a button reached with Tab, not one clicked with the mouse", () => {
        mouseUsed()
        expect(pressesFocusedButton(" ", "BUTTON")).toBe(false) // Space still advances the slide after a click
        pressesFocusedButton("Tab", "BODY")
        expect(pressesFocusedButton("Enter", "BUTTON")).toBe(true)
        expect(pressesFocusedButton(" ", "BUTTON")).toBe(true)
        expect(pressesFocusedButton("ArrowRight", "BUTTON")).toBe(false)
        expect(pressesFocusedButton("Enter", "BODY")).toBe(false)
        mouseUsed()
        expect(pressesFocusedButton("Enter", "BUTTON")).toBe(false)
    })
})

describe("English only", () => {
  it("has no Tagalog in the song screens", () => {
    for (const name of ["MakeSong", "SongList", "SongCenter"])
      expect(read(`src/frontend/components/songs/${name}.svelte`)).not.toMatch(
        TAGALOG,
      );
  });

  it("has no Tagalog or Taglish in API key guides, first-run guide, live transcript, or assistant hints", () => {
    for (const path of [
      "src/frontend/ai/components/popups/AiKeyCard.svelte",
      "src/frontend/ai/components/popups/keyGuides.ts",
      "src/frontend/utils/firstRunGuide.ts",
      "src/frontend/components/drawer/bible/LiveSermonView.svelte",
      "src/frontend/ai/components/CommandChatbox.svelte",
      "src/frontend/ai/components/settings/STTOptions.svelte",
      "src/frontend/utils/helpContent.ts",
      "src/frontend/components/drawer/bible/languagePacks.ts",
    ]) {
      const content = read(path);
      expect(content, path).not.toMatch(TAGALOG);
      expect(content, path).not.toMatch(/Taglish/i);
    }
  });
});
