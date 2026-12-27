import Database from "better-sqlite3"
import fs from "fs"
import os from "os"
import path from "path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { looksLikeGroupLabel, readEwSongs, splitEwSlides } from "../../frontend/converters/ewSongs"
import { easyWorshipRoots, findEasyWorshipFolder, findEasyWorshipFolders, findEasyWorshipUnder } from "./easyworshipFolders"
import { readSqliteCopy, readSqliteTables } from "./readSqliteTables"

// synthetic EasyWorship 6/7 databases: Songs.db table "song", SongWords.db table "word" (RTF)
const rtf = (...paras: string[]) => "{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}" + paras.map((p) => `{\\pard\\plain\\f0\\fs60 ${p}\\par}`).join("") + "}"
const marker = "{\\pard\\sdslidemarker\\par}"

let dir = ""
beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ew-test-"))
    const songs = new Database(path.join(dir, "Songs.db"))
    songs.exec("create table song (rowid integer primary key, title text, author text, copyright text, reference_number text, description text, song_uid text)")
    const addSong = songs.prepare("insert into song values (?,?,?,?,?,?,?)")
    addSong.run(1, "Amazing Grace", "John Newton", "Public Domain", "22025", "slow", "uid-1")
    addSong.run(2, "Salamat Panginoon", "Jane Cruz", "(c) 2020", "", "", "uid-2")
    songs.close()
    const words = new Database(path.join(dir, "SongWords.db"))
    words.exec("create table word (rowid integer primary key, song_id integer, words text)")
    const addWords = words.prepare("insert into word values (?,?,?)")
    addWords.run(1, 1, rtf("Verse 1", "Amazing grace how sweet the sound", "That saved a wretch like me") + marker + rtf("Chorus", "I once was lost\\'e9 but now am found"))
    addWords.run(2, 2, rtf("Salamat po, Panginoon", "\\u8217?Yong kabutihan"))
    addWords.run(3, 99, null as any) // bad row: no words, no song
    addWords.run(4, 3, "{\\rtf1 broken {{ rtf")
    words.close()
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("EasyWorship songs", () => {
    it("reads both databases into songs with title, author, CCLI and slides", () => {
        const data = [{ content: readSqliteTables(path.join(dir, "SongWords.db")) }, { content: readSqliteTables(path.join(dir, "Songs.db")) }]
        const { songs, failed } = readEwSongs(data)
        const grace = songs.find((s) => s.key === "uid-1")!
        expect(grace).toMatchObject({ title: "Amazing Grace", author: "John Newton", copyright: "Public Domain", ccli: "22025", notes: "slow" })
        expect(grace.slides).toEqual([
            ["Verse 1", "Amazing grace how sweet the sound", "That saved a wretch like me"],
            ["Chorus", "I once was lost\u00e9 but now am found"]
        ])
        expect(songs.find((s) => s.key === "uid-2")!.slides[0]).toEqual(["Salamat po, Panginoon", "\u2019Yong kabutihan"])
        expect(failed).toBe(2) // the row without words and song, and the broken RTF row with no title and under 3 words
    })

    it("reads a copy without touching the EasyWorship file, even while it is being written", () => {
        const file = path.join(dir, "Songs.db")
        const before = fs.readdirSync(dir).map((f) => [f, fs.statSync(path.join(dir, f)).mtimeMs])
        const writer = new Database(file)
        writer.exec("begin exclusive")
        expect(readSqliteCopy(file).song.length).toBe(2)
        writer.exec("rollback")
        writer.close()
        expect(fs.readdirSync(dir).map((f) => [f, fs.statSync(path.join(dir, f)).mtimeMs])).toEqual(before)
    })

    it("works with only SongWords.db (no titles)", () => {
        const { songs } = readEwSongs([{ content: readSqliteTables(path.join(dir, "SongWords.db")) }])
        expect(songs.find((s) => s.key === "ew_1")?.slides.length).toBe(2)
    })

    it("splits a new slide at each Verse/Chorus/Bridge label", () => {
        expect(["Verse 1", "chorus", "Pre-Chorus", "Bridge 2:", "Verse"].every(looksLikeGroupLabel)).toBe(true)
        expect(["Verses of old", "Amazing"].some(looksLikeGroupLabel)).toBe(false)
        expect(splitEwSlides(rtf("Verse 1", "a", "Chorus", "b"))).toEqual([
            ["Verse 1", "a"],
            ["Chorus", "b"]
        ])
    })

    it("a blank paragraph starts a new slide, with labels or without, nested or flat", () => {
        expect(splitEwSlides(rtf("a", "b", "", "c", "d"))).toEqual([
            ["a", "b"],
            ["c", "d"]
        ])
        expect(splitEwSlides(rtf("Verse 1", "a", "b", "", "Chorus", "c"))).toEqual([
            ["Verse 1", "a", "b"],
            ["Chorus", "c"]
        ])
        expect(splitEwSlides("{\\rtf1\\ansi a\\par b\\par \\par c\\par d\\par }")).toEqual([
            ["a", "b"],
            ["c", "d"]
        ])
        expect(splitEwSlides(rtf("", "", "a", "", "", "b"))).toEqual([["a"], ["b"]]) // no empty slides
    })

    it("counts a row with no title and fewer than 3 words as failed, but keeps a short titled song", () => {
        const data = [
            {
                content: {
                    word: [
                        { song_id: 1, words: rtf("Hallelujah") },
                        { song_id: 2, words: rtf("Holy") },
                        { song_id: 3, words: "{\\rtf1 {{{ broken" }
                    ]
                }
            },
            { content: { song: [{ rowid: 2, title: "Holy" }] } }
        ]
        const { songs, failed } = readEwSongs(data)
        expect(songs.map((x) => x.title)).toEqual(["Holy"])
        expect(failed).toBe(2)
    })

    it("never throws on bad input", () => {
        expect(readEwSongs(undefined as any)).toEqual({ songs: [], failed: 0 })
        expect(readEwSongs([{ content: { word: [null, {}] } }]).songs).toEqual([])
    })
})

describe("EasyWorship folder finder", () => {
    it("finds Default/v6.1 in Documents, also with spaces in the user name and a custom profile", () => {
        const base = fs.mkdtempSync(path.join(os.tmpdir(), "ew-find-"))
        const docs = path.join(base, "Juan dela Cruz", "Documents")
        const data = path.join(docs, "Softouch", "EasyWorship", "Default", "v6.1", "Databases", "Data")
        fs.mkdirSync(data, { recursive: true })
        fs.writeFileSync(path.join(data, "SongWords.db"), "")
        fs.writeFileSync(path.join(data, "Songs.db"), "")
        const other = path.join(docs, "Softouch", "EasyWorship 7", "Church", "v7.0", "Databases", "Data")
        fs.mkdirSync(other, { recursive: true })
        fs.writeFileSync(path.join(other, "songswords.db"), "")

        const found = findEasyWorshipFolders([docs, docs, "C:\\does\\not\\exist"])
        expect(found.map((f) => f.dir).sort()).toEqual([data, other].sort())
        expect(found.find((f) => f.dir === data)!.songs).toBe(path.join(data, "Songs.db"))
        expect(found.find((f) => f.dir === other)!.songs).toBeNull()
        fs.rmSync(base, { recursive: true, force: true })
    })

    it("accepts a Data folder given by hand (any file name case)", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ew-manual-"))
        expect(findEasyWorshipFolder(dir)).toBeNull()
        fs.writeFileSync(path.join(dir, "SONGWORDS.DB"), "")
        expect(findEasyWorshipFolder(dir)).toEqual({ dir, words: path.join(dir, "SONGWORDS.DB"), songs: null })
    })

    it("returns nothing when EasyWorship is not installed", () => {
        expect(findEasyWorshipFolders([os.tmpdir() + "/nope-" + Date.now()])).toEqual([])
    })

    it("builds the Windows search roots", () => {
        const roots = easyWorshipRoots({ USERPROFILE: "C:\\Users\\Ana Reyes", PUBLIC: "C:\\Users\\Public", ProgramData: "C:\\ProgramData" } as any, "D:\\Docs")
        expect(roots[0]).toBe("D:\\Docs")
        expect(roots.length).toBe(5)
    })

    it("finds SongWords.db from Data, Softouch, EasyWorship, or a USB parent folder within bounded depth", () => {
        const usb = fs.mkdtempSync(path.join(os.tmpdir(), "ew-usb-"))
        const softouch = path.join(usb, "Softouch")
        const ew = path.join(softouch, "EasyWorship")
        const data = path.join(ew, "Default", "v6.1", "Databases", "Data")
        fs.mkdirSync(data, { recursive: true })
        fs.writeFileSync(path.join(data, "SongWords.db"), "")
        fs.writeFileSync(path.join(data, "Songs.db"), "")

        const expected = [{ dir: data, words: path.join(data, "SongWords.db"), songs: path.join(data, "Songs.db") }]
        expect(findEasyWorshipUnder(data)).toEqual(expected)
        expect(findEasyWorshipUnder(ew)).toEqual(expected)
        expect(findEasyWorshipUnder(softouch)).toEqual(expected)
        expect(findEasyWorshipUnder(usb)).toEqual(expected)

        // depth bound stops before reaching Data (usb -> Softouch -> EasyWorship -> Default -> v6.1 -> Databases -> Data is depth 6)
        expect(findEasyWorshipUnder(usb, 3)).toEqual([])

        // folder with no SongWords.db returns empty
        const empty = fs.mkdtempSync(path.join(os.tmpdir(), "ew-empty-"))
        expect(findEasyWorshipUnder(empty)).toEqual([])

        fs.rmSync(usb, { recursive: true, force: true })
        fs.rmSync(empty, { recursive: true, force: true })
    })
})
