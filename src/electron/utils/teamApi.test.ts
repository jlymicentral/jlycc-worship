import { afterEach, describe, expect, it, vi } from "vitest"
import { SAVED_LIVE_KEY, SAVED_TEAM_KEY } from "../../types/SavedKeys"
import { teamApiFetch } from "./teamApi"

const keys = { team: () => "mwt_real", live: () => "live_real" }
afterEach(() => vi.unstubAllGlobals())

describe("team requests from main", () => {
    it("swaps the placeholder for the saved key and refuses redirects", async () => {
        const fetch = vi.fn().mockImplementation(async () => new Response("ok", { status: 200 }))
        vi.stubGlobal("fetch", fetch)
        await teamApiFetch({ url: "https://x.test/api/team/v1/invite", method: "GET", headers: { "X-Team-Key": SAVED_TEAM_KEY } }, keys)
        await teamApiFetch({ url: "https://x.test/api/live", method: "POST", headers: { "x-device-key": SAVED_LIVE_KEY } }, keys)
        expect(fetch.mock.calls[0][1].headers["X-Team-Key"]).toBe("mwt_real")
        expect(fetch.mock.calls[0][1].redirect).toBe("error")
        expect(fetch.mock.calls[1][1].headers["x-device-key"]).toBe("live_real")
    })

    it("sends nothing to plain http or other paths", async () => {
        const fetch = vi.fn()
        vi.stubGlobal("fetch", fetch)
        for (const url of ["http://x.test/api/live", "https://x.test/steal", "file:///api/live"]) await expect(teamApiFetch({ url, method: "GET", headers: {} }, keys)).rejects.toThrow()
        expect(fetch).not.toHaveBeenCalled()
    })
})
