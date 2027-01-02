import { describe, expect, it } from "vitest"
import { fillBackground, getPlayerFrameStyle } from "../../frontend/components/drawer/player/playerHelper"
import { parseSingleVideoLink } from "./youtubePlaylist"

const id = "dQw4w9WgXcQ"

describe("single video link", () => {
    it("accepts watch, youtu.be, shorts, live and mixes", () => {
        for (const link of [`https://www.youtube.com/watch?v=${id}&t=10`, `youtu.be/${id}?si=abc`, `https://m.youtube.com/live/${id}`, `https://www.youtube.com/watch?v=${id}&list=RD${id}`]) expect(parseSingleVideoLink(link)).toEqual({ id, short: false })
        expect(parseSingleVideoLink(`https://youtube.com/shorts/${id}`)).toEqual({ id, short: true })
    })

    it("leaves playlists, channels and junk to the list loader", () => {
        for (const link of [`https://www.youtube.com/watch?v=${id}&list=PLabcdefghij`, "https://www.youtube.com/playlist?list=PLabcdefghij", "https://www.youtube.com/@name/videos", `https://evil.com/watch?v=${id}`, `https://youtube.com.evil.com/watch?v=${id}`, "https://youtu.be/short", "PLabcdefghij123", ""]) expect(parseSingleVideoLink(link)).toBeNull()
    })
})

describe("background fill", () => {
    it("forces cover on backgrounds and keeps the foreground choice", () => {
        const style = { fit: "contain" }
        expect(fillBackground(style, false).fit).toBe("cover")
        expect(fillBackground(style, true)).toBe(style)
    })
})

describe("online player fit", () => {
    it("cover fills the box with the video shape and crops the rest", () => {
        expect(getPlayerFrameStyle("cover", "center", 1600, 1200)).toMatch(/^width: 2133\.33\d*px;height: 1200px;left: -266\.66\d*px;top: 0px;$/)
        expect(getPlayerFrameStyle("cover", "0% 0%", 1600, 1200)).toContain("left: 0px")
    })

    it("fill stretches, contain is left alone", () => {
        expect(getPlayerFrameStyle("fill", "center", 1600, 1200)).toContain("height: 900px;left: 0px;top: 150px;transform: scale(1, 1.33")
        for (const fit of ["contain", "blur", ""]) expect(getPlayerFrameStyle(fit, "center", 1600, 1200)).toBe("")
        expect(getPlayerFrameStyle("cover", "center", 0, 0)).toBe("")
    })
})
