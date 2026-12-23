import { describe, expect, it } from "vitest"
import { clampOrbPos, DEFAULT_ORB_POS, loadOrbPos, ORB_POS_KEY, saveOrbPos } from "./orbPosition"

const memStorage = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}

describe("orb position", () => {
    it("clamps inside the viewport with an 8px margin", () => {
        const vp = { width: 800, height: 600 }
        expect(clampOrbPos({ right: -50, bottom: -50 }, vp)).toEqual({ right: 8, bottom: 8 })
        expect(clampOrbPos({ right: 5000, bottom: 5000 }, vp)).toEqual({ right: 800 - 62 - 8, bottom: 600 - 62 - 8 })
        expect(clampOrbPos({ right: 100.4, bottom: 200.6 }, vp)).toEqual({ right: 100, bottom: 201 })
        expect(clampOrbPos({ right: NaN, bottom: Infinity }, vp)).toEqual({ right: 8, bottom: 8 })
    })

    it("persists under mw-orb-pos and falls back to the default on missing/corrupt data", () => {
        const s = memStorage()
        expect(loadOrbPos(s)).toEqual(DEFAULT_ORB_POS)
        saveOrbPos(s, { right: 120, bottom: 300 })
        expect(s.getItem(ORB_POS_KEY)).toBe('{"right":120,"bottom":300}')
        expect(loadOrbPos(s)).toEqual({ right: 120, bottom: 300 })
        s.setItem(ORB_POS_KEY, "{bad json")
        expect(loadOrbPos(s)).toEqual(DEFAULT_ORB_POS)
        s.setItem(ORB_POS_KEY, '{"right":"x","bottom":1}')
        expect(loadOrbPos(s)).toEqual(DEFAULT_ORB_POS)
        expect(loadOrbPos(undefined)).toEqual(DEFAULT_ORB_POS)
    })
})
