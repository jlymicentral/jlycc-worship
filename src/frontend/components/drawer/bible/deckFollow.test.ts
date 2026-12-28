import { describe, expect, it } from "vitest"
import { createAutopilot } from "./autopilotCore"
import { selectLineupEntries } from "./deckFollow"

describe("P2 #11: Follow sermon slide decks in addition to songs", () => {
    it("includes only songs when followDecks is false and includes sermon decks when true", () => {
        const planned: [string, { name: string }][] = [
            ["song-1", { name: "Amazing Grace" }],
            ["deck-1", { name: "Sunday Sermon: Walking in Faith" }]
        ]
        const isSong = (id: string) => id.startsWith("song-")

        expect(selectLineupEntries(planned, isSong, false).map(([id]) => id)).toEqual(["song-1"])
        expect(selectLineupEntries(planned, isSong, true).map(([id]) => id)).toEqual(["song-1", "deck-1"])
    })

    it("advances sermon deck slides when spoken words match slide points", () => {
        const brain = createAutopilot({ detect: () => null })
        brain.setSongs([
            {
                id: "deck-1",
                name: "Sunday Sermon",
                slides: [
                    "Point One: Trust God in Every Storm",
                    "Point Two: Forgive Those Who Hurt You Completely",
                    "Point Three: Walk Daily in Humble Obedience"
                ]
            }
        ])

        // Confirm sermon deck follow across two lines on slide 0, then advance to slide 1
        const e1 = brain.ingest("Point One trust God in every storm", 10)
        const e2 = brain.ingest("trust God in every storm today", 12)
        const e3 = brain.ingest("Point Two forgive those who hurt you completely", 16)
        const slideEvents = [...e1, ...e2, ...e3].filter((e) => e.kind === "song")
        expect(slideEvents.length).toBeGreaterThan(0)
        expect(slideEvents[slideEvents.length - 1]).toMatchObject({ kind: "song", songId: "deck-1", slide: 1 })
    })
})
