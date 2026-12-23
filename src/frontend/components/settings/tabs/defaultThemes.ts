import type { Themes } from "../../../../types/Settings"

// Dark-only EW8-matched palette sampled via PIL from worship-reference/live-ew-main.png & live-settings-0.png:
// - Pane bg (Schedule/Preview/Live/Sidebar): #2c2c2c
// - Settings panel / raised surface:         #363636
// - Library tree / inset surface:            #202020
// - Deepest chrome / borders:                #181818
// - Active blue selection highlight:         #396dce
// - Primary light text:                      #e8e8e8
export const EW_DARK_THEME: Themes = {
    name: "default",
    default: true,
    font: {
        family: "",
        size: "1em"
    },
    colors: {
        primary: "#2c2c2c",
        "primary-lighter": "#363636",
        "primary-darker": "#202020",
        "primary-darkest": "#181818",
        text: "#e8e8e8",
        textInvert: "#181818",
        "secondary-text": "#ffffff",
        secondary: "#396dce",
        "secondary-opacity": "rgba(57, 109, 206, 0.45)",
        hover: "rgb(255 255 255 / 0.06)",
        focus: "rgb(255 255 255 / 0.12)"
    }
}

export const defaultThemes: { [key: string]: Themes } = {
    default: EW_DARK_THEME
}
