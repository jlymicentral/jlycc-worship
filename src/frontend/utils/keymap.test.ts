import { describe, expect, it } from "vitest"
import { ACTIONS, comboOf, currentKey, forwardedKey, isAllowed, readKeymap, refusal, route, toStored, type ActionId } from "./keymap"

const ids = Object.keys(ACTIONS) as ActionId[]
const defaults = readKeymap(undefined)

describe("shortcut map", () => {
    it("defaults are unique, at most two keys, and can be typed back in", () => {
        const used = ids.map((id) => ACTIONS[id].def).filter(Boolean)
        expect(new Set(used).size).toBe(used.length)
        used.forEach((key) => expect(key.replace("Ctrl+", "").includes("+"), key).toBe(false))
        ids.forEach((id) => ACTIONS[id].def && expect(refusal(defaults, id, ACTIONS[id].def), id).toBe(""))
    })

    it("reads key presses as one key or Ctrl + key only", () => {
        expect(comboOf("s", true, false, false)).toBe("Ctrl+S")
        expect(comboOf(" ", false, false, false)).toBe("Space")
        expect(comboOf("s", true, true, false)).toBeNull()
        expect(comboOf("Enter", false, false, true)).toBeNull()
    })

    it("refuses conflicts and reserved keys", () => {
        expect(refusal(defaults, "logo", "F6")).toContain("Black screens")
        for (const key of ["Ctrl+C", "Ctrl+V", "Ctrl+W", "Ctrl+Q", "Ctrl+2", "Ctrl+.", "Ctrl+F4", "F11", "A", "Enter", "Escape", "Tab"]) expect(isAllowed(key), key).toBe(false)
        expect(refusal(defaults, "logo", "Ctrl+C")).toContain("reserved")
        expect(refusal(defaults, "logo", "Ctrl+J")).toContain("Text edit")
    })

    it("persists only what the user changed", () => {
        const changed = { ...defaults, logo: "Ctrl+O", outputs: "Ctrl+P" }
        const saved = JSON.parse(JSON.stringify(toStored(changed)))
        expect(saved).toEqual({ logo: "Ctrl+O", outputs: "Ctrl+P" })
        expect(readKeymap(saved)).toEqual(changed)
    })

    it("falls back to defaults when the stored map is broken", () => {
        for (const broken of [null, "nonsense", 7, [], { blackout: 5, failSafe: "", autopilotOff: "Ctrl+Shift+9", clearSlide: {} }]) expect(readKeymap(broken)).toEqual(defaults)
        // two actions on one key, and an action sitting on an emergency key
        expect(readKeymap({ logo: "Ctrl+9", save: "F6" })).toEqual(defaults)
        const map = readKeymap({ logo: "Ctrl+O", chat: "Ctrl+O", newShow: "F8", quickSearch: "Ctrl+Y" })
        expect(map).toEqual(defaults)
    })

    it("routes a remapped key to the default the handlers know", () => {
        const map = readKeymap({ blackout: "F10", failSafe: "Ctrl+0", logo: "Ctrl+F1" })
        expect(route(map, "F10", false)).toEqual({ do: "send", combo: "F6" })
        expect(route(map, "Ctrl+0", false)).toEqual({ do: "send", combo: "F8" })
        expect(route(map, "Ctrl+F1", false)).toEqual({ do: "click", id: "logo" })
        expect(route(map, "F1", false)).toEqual({ do: "native" })
        // two actions swapped
        const swapped = readKeymap({ blackout: "F8", failSafe: "F6" })
        expect(route(swapped, "F8", false)).toEqual({ do: "send", combo: "F6" })
        expect(route(swapped, "F6", false)).toEqual({ do: "send", combo: "F8" })
    })

    it("swallows a default that was moved away", () => {
        const map = readKeymap({ blackout: "F10", save: "F12", logo: "Ctrl+0" })
        for (const old of ["F6", "Ctrl+S", "Ctrl+P"]) expect(route(map, old, false), old).toEqual({ do: "swallow" })
        expect(route(readKeymap({ goLive: "F10" }), "Space", true)).toEqual({ do: "native" })
    })

    it("never takes a typed key or fires a button from a text field", () => {
        const map = readKeymap({ goLive: "F12", logo: "Ctrl+0" })
        expect(route(map, "Space", true)).toEqual({ do: "native" })
        expect(route(map, "Ctrl+0", true)).toEqual({ do: "native" })
        expect(route(readKeymap({ blackout: "Ctrl+0" }), "Ctrl+0", true)).toEqual({ do: "native" })
    })

    it("tooltips follow the map", () => {
        const map = readKeymap({ newShow: "F7", acceptSuggestion: "Ctrl+K" })
        expect(currentKey("Ctrl+K", map)).toBe("F7")
        expect(currentKey("Ctrl+Enter", map)).toBe("Ctrl+Enter")
    })

    it("never leaves a moved default to the old handler while typing", () => {
        const swapped = readKeymap({ blackout: "Ctrl+O", outputs: "F6" })
        expect(route(swapped, "Ctrl+O", true)).toEqual({ do: "swallow" })
        const clicked = readKeymap({ logo: "Ctrl+O", outputs: "Ctrl+P" })
        expect(route(clicked, "Ctrl+O", true)).toEqual({ do: "swallow" })
        // a key that was nobody's default stays a normal text key
        expect(route(readKeymap({ blackout: "Ctrl+0" }), "Ctrl+0", true)).toEqual({ do: "native" })
    })

    it("follows the remapped keys when a focused output window forwards them", () => {
        const map = readKeymap({ blackout: "F10", logo: "Ctrl+0" })
        expect(forwardedKey(map, { key: "F6" })).toBeNull()
        expect(forwardedKey(map, { key: "F10" })).toEqual({ key: "F6" })
        expect(forwardedKey(map, { key: "0", ctrlKey: true })).toEqual({ click: "logo" })
        expect(forwardedKey(map, { key: "ArrowRight" })).toEqual({ key: "ArrowRight" })
        expect(forwardedKey(readKeymap({ goLive: "F10" }), { key: "F10" })).toEqual({ key: " " })
        expect(forwardedKey(readKeymap({ goLive: "F10" }), { key: " " })).toBeNull()
    })

    it("lets a shortcut with no default be cleared again", () => {
        expect(refusal(readKeymap({ newProject: "Ctrl+0" }), "newProject", "")).toBe("")
    })
})
