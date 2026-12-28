import type { Themes } from "../../../../types/Settings"

// Dark-only Obsidian Graphite + Sanctuary Teal palette (approved J-mw-138 redesign).
// Live/preview/danger colors and hairline borders are in public/global.css.
export const EW_DARK_THEME: Themes = {
    name: "default",
    default: true,
    font: {
        family: "-apple-system, BlinkMacSystemFont, 'Inter', 'Atkinson Hyperlegible', 'Segoe UI', Roboto, sans-serif",
        size: "1em"
    },
    colors: {
        primary: "#121620",
        "primary-lighter": "#181d2a",
        "primary-darker": "#0e121b",
        "primary-darkest": "#0b0e14",
        text: "#f1f5f9",
        textInvert: "#042f2e",
        "secondary-text": "#042f2e",
        secondary: "#2dd4bf",
        "secondary-opacity": "rgba(45, 212, 191, 0.14)",
        hover: "rgba(255, 255, 255, 0.06)",
        focus: "rgba(255, 255, 255, 0.12)"
    }
}

export const defaultThemes: { [key: string]: Themes } = {
    default: EW_DARK_THEME
}
