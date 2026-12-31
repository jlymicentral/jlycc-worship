import { writable } from "svelte/store"
import { describe, expect, it, vi } from "vitest"
import { watchChanges } from "./watchChanges"

vi.mock("../components/helpers/array", () => ({ clone: <T>(value: T) => structuredClone(value) }))

const song = (n: number) => ({ name: `Test song ${n}`, slides: { a: { items: [{ lines: [`made up line ${n}`] }] } } })

describe("unsaved-changes watcher with a large library", () => {
    it("does not copy the whole library again for every song loaded", () => {
        const cache = writable<Record<string, any>>({})
        const saved = writable(true)
        const normalise = vi.fn((value: any) => value)
        watchChanges(cache, saved, normalise, () => saved.set(false))
        normalise.mockClear()

        for (let n = 0; n < 2000; n++) cache.update((a) => ((a[n] = song(n)), a))

        expect(normalise).toHaveBeenCalledTimes(1)
    })

    it("still sees an edit after a save, and ignores a no-op update", () => {
        const cache = writable<Record<string, any>>({ a: song(1) })
        const saved = writable(false)
        const onChange = vi.fn(() => saved.set(false))
        watchChanges(cache, saved, (value) => value, onChange)

        saved.set(true)
        cache.update((a) => a)
        expect(onChange).not.toHaveBeenCalled()
        cache.update((a) => ((a.a.name = "Renamed"), a))
        expect(onChange).toHaveBeenCalledTimes(1)
    })
})
