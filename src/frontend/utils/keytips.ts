import { drawerTabs } from "../values/tabs"

// "Label [Key]" is what TooltipManager highlights; works on translation keys too
export const keyTip = (title: string, key?: string) => (key ? `${title} [${key}]` : title)

// how the tag reads: "^C" for Ctrl+C; a mac keeps its Cmd wording
export const keyLabel = (key: string, mac = false) => (mac ? key.replace("Ctrl", "Cmd").replaceAll("+", " + ") : key.replace("Ctrl+", "^"))

// Ctrl+1..8 open the library tabs in the order of drawerTabs
export function drawerTabKey(id: string) {
    const index = Object.keys(drawerTabs).indexOf(id)
    return index < 0 ? undefined : `Ctrl+${index + 1}`
}
