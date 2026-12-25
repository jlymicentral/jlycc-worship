import { describe, expect, it } from "vitest"
import { defaultThemes, EW_DARK_THEME } from "./defaultThemes"
import { settingsTabs } from "../../../values/tabs"

describe("Dark-only EW8 palette (lane 1)", () => {
    it("exposes only the dark EW8 default theme with no light or magenta themes", () => {
        expect(Object.keys(defaultThemes)).toEqual(["default"])
        expect(defaultThemes.default).toEqual(EW_DARK_THEME)
        expect(EW_DARK_THEME.colors.primary).toBe("#151922")
        expect(EW_DARK_THEME.colors["primary-darker"]).toBe("#101319")
        expect(EW_DARK_THEME.colors.secondary).toBe("#e0a32e")
        expect(JSON.stringify(defaultThemes).toLowerCase()).not.toContain("f0008c")
    })

    it("hides the theme picker from settingsTabs", () => {
        expect(settingsTabs).not.toContain("theme")
    })
})
