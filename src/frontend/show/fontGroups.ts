// The picker's font groups. Pure.
export const CALLIGRAPHY = ["Dancing Script", "Great Vibes", "Pacifico", "Satisfy", "Allura", "Parisienne", "Sacramento", "Lobster", "Caveat", "Kaushan Script"]
// readable on a big screen
export const RECOMMENDED = ["Montserrat", "Poppins", "Open Sans", "Lato", "Roboto", "Source Sans 3", "Nunito Sans", "Oswald", "Arial", "Verdana"]

const SCRIPT_NAME = /script|hand|brush|calli|cursive|vibes|chancery/i

export const bare = (family: string) => family.replace(/['"]/g, "").split(",")[0].trim()

export interface FontGroup {
    title: string
    fonts: string[]
}

/** system: every family the app found on this PC (bundled ones included). */
export function fontGroups(system: string[], search = ""): FontGroup[] {
    const installed = [...new Set(system.map(bare))].filter((name) => name && !RECOMMENDED.includes(name) && !CALLIGRAPHY.includes(name)).sort((a, b) => a.localeCompare(b))
    const matches = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase())
    return [
        { title: "Recommended", fonts: RECOMMENDED.filter(matches) },
        { title: "Calligraphy (for titles and highlights)", fonts: [...CALLIGRAPHY, ...installed.filter((name) => SCRIPT_NAME.test(name))].filter(matches) },
        { title: "Installed on this PC", fonts: installed.filter((name) => !SCRIPT_NAME.test(name)).filter(matches) }
    ].filter((group) => group.fonts.length)
}

/** Only known once the PC's fonts have been listed; "" is the theme's own font. */
export function isFontMissing(family: string, system: string[]) {
    const name = bare(family)
    if (!name || !system.length) return false
    return ![...system.map(bare), ...CALLIGRAPHY].some((other) => other.toLowerCase() === name.toLowerCase())
}
