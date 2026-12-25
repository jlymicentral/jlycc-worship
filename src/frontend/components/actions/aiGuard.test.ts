import { describe, expect, it } from "vitest"
import { aiGuard } from "./aiGuard"

const screen = { shows: { a: { name: "Live Song" }, b: { name: "Other" } }, liveShows: ["a"], failSafe: false, locked: false }

describe("aiGuard", () => {
    it("lets a setup-only AI add songs but not rewrite the one on screen", () => {
        const data = {
            action: "import_songs_from_text",
            songs: [
                { title: "Live Song", lyrics: "x" },
                { title: "New", lyrics: "y" }
            ]
        }
        expect(aiGuard(data, "setup", screen)?.songs).toEqual([{ title: "New", lyrics: "y" }])
        expect(aiGuard({ action: "create_show", name: "Live Song", text: "x", overwrite: true }, "setup", screen)).toBeNull()
        expect(aiGuard({ action: "create_show", id: "a", name: "New", text: "x" }, "setup", screen)).toEqual({ action: "create_show", name: "New", text: "x" })
        expect(aiGuard({ action: "create_project", id: "p1", name: "Sunday" }, "setup", screen)).toEqual({ action: "create_project", name: "Sunday" })
    })

    it("never lets any AI lift the fail-safe cover or unlock an output", () => {
        const covered = { ...screen, failSafe: true, locked: true }
        expect(aiGuard({ action: "trigger_failsafe" }, "holder", covered)).toBeNull()
        expect(aiGuard({ action: "trigger_failsafe", active: false }, "holder", covered)).toBeNull()
        expect(aiGuard({ action: "trigger_failsafe", active: true }, "holder", covered)).not.toBeNull()
        expect(aiGuard({ action: "trigger_failsafe" }, "holder", screen)).not.toBeNull()
        expect(aiGuard({ action: "lock_output" }, "holder", covered)).toBeNull()
        expect(aiGuard({ action: "lock_output", value: true }, "holder", covered)).not.toBeNull()
    })
})
