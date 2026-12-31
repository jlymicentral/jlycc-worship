import { Main } from "../../types/IPC/Main"
import { requestMain } from "../IPC/main"

/** `fetch` for Team Dashboard and Musician Live calls: main sends them and adds the saved key. */
export const teamApiFetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const request = { url: String(input), method: init.method || "GET", headers: { ...(init.headers as Record<string, string>) }, body: init.body as string | undefined }
    const res = await requestMain(Main.TEAM_API_FETCH, request, undefined, 20000)
    if (!res) throw new Error("Could not reach the Team Dashboard.")
    return new Response(res.body || null, { status: res.status })
}) as typeof fetch
