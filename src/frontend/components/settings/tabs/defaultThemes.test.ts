import { describe, expect, it } from "vitest"
import { defaultThemes, EW_DARK_THEME } from "./defaultThemes"
import { settingsTabs } from "../../../values/tabs"

describe("Dark-only Obsidian Graphite palette (approved redesign)", () => {
    it("exposes only the dark Obsidian Graphite + Sanctuary Teal default theme with no light or magenta themes", () => {
        expect(Object.keys(defaultThemes)).toEqual(["default"])
        expect(defaultThemes.default).toEqual(EW_DARK_THEME)
        expect(EW_DARK_THEME.colors.primary).toBe("#121620")
        expect(EW_DARK_THEME.colors["primary-darker"]).toBe("#0e121b")
        expect(EW_DARK_THEME.colors.secondary).toBe("#2dd4bf")
        expect(JSON.stringify(defaultThemes).toLowerCase()).not.toContain("f0008c")
    })

    it("hides the theme picker from settingsTabs", () => {
        expect(settingsTabs).not.toContain("theme")
    })
})
