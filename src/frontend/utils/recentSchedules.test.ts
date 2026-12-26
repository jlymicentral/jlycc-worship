import { describe, expect, it, vi } from "vitest"
import { readRecentSchedules } from "./recentSchedules"

vi.mock("../stores", () => ({ activeProject: {}, projects: {} }))

describe("recent schedules", () => {
    it("is empty, not an error, when storage is corrupted", () => {
        vi.stubGlobal("localStorage", { getItem: () => "{broken" })
        vi.spyOn(console, "warn").mockImplementation(() => {})
        expect(readRecentSchedules()).toEqual([])
        vi.unstubAllGlobals()
    })
})
