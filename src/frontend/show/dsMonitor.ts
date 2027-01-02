// The stage screen for singers and musicians: now large, what comes next, chords and the clock.
import type { StageLayout } from "../../types/Stage"

export const DS_MONITOR = "ds_monitor"

const chords = { enabled: true, color: "#ffd54f" }
const text = "font-family: Arial;font-weight:bold;"

export const dsMonitorLayout = (): StageLayout => ({
    name: "Band Monitor",
    disabled: false,
    password: "",
    settings: {},
    items: {
        clock: { type: "clock", style: "left:1500px;top:15px;width:400px;height:100px;font-family: Arial;font-weight:bold;color:#ffd54f;", align: "" },
        current: { type: "slide_text", chords, style: `left:25px;top:125px;width:1870px;height:610px;${text}`, align: "" },
        next: { type: "slide_text", slideOffset: 1, chords, style: `left:25px;top:765px;width:1870px;height:295px;${text}color:#aaaaaa;`, align: "" }
    }
})

/** Installs made before the "Band" wording saved the old default name; a name the operator typed is kept. */
export function renameOldBandDefault<T extends Record<string, any>>(saved: T): T {
    const item = (saved as any)?.[DS_MONITOR]
    if (item?.name === "DS monitor") item.name = "Band Monitor"
    Object.values(saved || {}).forEach((a: any) => {
        if (a?.stageOutput === DS_MONITOR && a.name === "DS monitor") a.name = "Band Monitor"
    })
    return saved
}
