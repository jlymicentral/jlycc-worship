import { describe, expect, it } from "vitest"
import { songList } from "./songs"

const shows: any = { a: { name: "Zion", category: "song" }, b: { name: "amazing", category: null, locked: true }, c: { name: "Sermon", category: "ppt" }, d: { name: "Old", category: "arch" }, e: { name: "Hymn", category: "hymns" } }
const categories: any = { song: { icon: "song" }, hymns: { icon: "song" }, ppt: { icon: "presentation" }, arch: { icon: "song", isArchive: true } }
const ids = (category: string, query = "") => songList(shows, categories, category, query).map((a) => a.id)

describe("song list", () => {
    it("shows songs only, sorted, by category, lock and title", () => {
        expect(ids("all")).toEqual(["b", "e", "a"])
        expect(ids("hymns")).toEqual(["e"])
        expect(ids("locked")).toEqual(["b"])
        expect(ids("all", " AMAZ ")).toEqual(["b"])
    })
})
