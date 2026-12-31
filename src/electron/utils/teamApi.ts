import { SAVED_LIVE_KEY, SAVED_TEAM_KEY, type TeamApiRequest } from "../../types/SavedKeys"

const KEY_HEADERS = ["x-team-key", "x-device-key"]

/** The Team Dashboard and Musician Live requests, sent from main so the saved key stays here. */
export async function teamApiFetch(request: TeamApiRequest, keys: { team: () => string; live: () => string }): Promise<{ status: number; body: string }> {
    const url = new URL(request.url)
    const local = url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname)
    if (url.protocol !== "https:" && !local) throw new Error("The Team Dashboard URL must start with https://")
    if (!/^\/(.*\/)?api\/(team\/v1\/|live(\/|$))/.test(url.pathname)) throw new Error("Not a Team Dashboard request")

    const headers = { ...request.headers }
    for (const name of Object.keys(headers)) {
        if (!KEY_HEADERS.includes(name.toLowerCase())) continue
        if (headers[name] === SAVED_TEAM_KEY) headers[name] = keys.team()
        else if (headers[name] === SAVED_LIVE_KEY) headers[name] = keys.live()
    }

    // no redirects: they would carry the key to another address
    const res = await fetch(url, { method: request.method, headers, body: request.body, redirect: "error", signal: AbortSignal.timeout(15000) })
    return { status: res.status, body: await res.text() }
}
