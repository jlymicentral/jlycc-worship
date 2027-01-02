import { expect, it } from "vitest"
import { renameOldBandDefault } from "./dsMonitor"

it("renames only the untouched old default", () => {
    expect(renameOldBandDefault({ ds_monitor: { name: "DS monitor" } }).ds_monitor.name).toBe("Band Monitor")
    expect(renameOldBandDefault({ ds_monitor: { name: "Choir screen" } }).ds_monitor.name).toBe("Choir screen")
    expect(renameOldBandDefault({ a1: { stageOutput: "ds_monitor", name: "DS monitor" }, b2: { name: "DS monitor" } })).toEqual({ a1: { stageOutput: "ds_monitor", name: "Band Monitor" }, b2: { name: "DS monitor" } })
})
