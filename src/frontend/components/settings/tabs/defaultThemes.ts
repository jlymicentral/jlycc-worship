import type { Themes } from "../../../../types/Settings"

// Dark-only palette of the 0.8 design: layered surfaces, one amber accent.
// Live/danger colors and the rest of the tokens are in public/global.css.
export const EW_DARK_THEME: Themes = {
    name: "default",
    default: true,
    font: {
        family: "'Atkinson Hyperlegible', 'Segoe UI', system-ui, sans-serif",
        size: "1em"
    },
    colors: {
        primary: "#151922",
        "primary-lighter": "#1b202b",
        "primary-darker": "#101319",
        "primary-darkest": "#0a0c10",
        text: "#f2f4f8",
        textInvert: "#111318",
        "secondary-text": "#111318",
        secondary: "#e0a32e",
        "secondary-opacity": "rgba(224, 163, 46, 0.14)",
        hover: "rgb(255 255 255 / 0.06)",
        focus: "rgb(255 255 255 / 0.12)"
    }
}

export const defaultThemes: { [key: string]: Themes } = {
    default: EW_DARK_THEME
}
