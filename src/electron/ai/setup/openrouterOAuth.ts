import { createHash, randomBytes } from "crypto"
import { shell } from "electron"
import http from "http"
import { fetchRequest } from "../../utils/requests"
import { setAiKey } from "./aiKeys"

const OPENROUTER_AUTH_URL = "https://openrouter.ai/auth"
const OPENROUTER_KEYS_API = "https://openrouter.ai/api/v1/auth/keys"
const OAUTH_TIMEOUT_MS = 180_000

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

export function createPkcePair(): { verifier: string; challenge: string; state: string } {
    const verifier = randomBytes(32).toString("base64url")
    const challenge = createHash("sha256").update(verifier).digest("base64url")
    const state = randomBytes(16).toString("base64url")
    return { verifier, challenge, state }
}

/**
 * OpenRouter OAuth PKCE flow with CSRF state check on loopback 127.0.0.1:0.
 * Stray local requests with missing/mismatched state are ignored rather than cancelling sign-in.
 */
export async function connectOpenRouterOAuth(): Promise<{ ok: boolean; error?: string }> {
    const { verifier, challenge, state } = createPkcePair()

    return new Promise((resolve) => {
        let settled = false
        let timer: NodeJS.Timeout | null = null

        const finish = (result: { ok: boolean; error?: string }) => {
            if (settled) return
            settled = true
            if (timer) clearTimeout(timer)
            try {
                server.close()
            } catch {
                // already closed
            }
            resolve(result)
        }

        const server = http.createServer(async (req, res) => {
            try {
                const url = new URL(req.url || "/", "http://localhost")
                if (url.pathname !== "/callback") {
                    res.writeHead(404)
                    res.end("Not found")
                    return
                }
                // M7: Ignore requests with missing or mismatched state so stray local hits cannot cancel OAuth
                const returnedState = url.searchParams.get("state")
                if (returnedState !== state) {
                    res.writeHead(400, { "content-type": "text/plain" })
                    res.end("Invalid state")
                    return
                }
                const code = url.searchParams.get("code")
                if (!code) {
                    res.writeHead(400, { "content-type": "text/html" })
                    res.end("<html><body><h2>Connection cancelled</h2><p>You can close this tab and paste a key in My Worship.</p></body></html>")
                    return finish({ ok: false, error: "No authorization code returned. Paste your key manually instead." })
                }

                const { data } = await fetchRequest(OPENROUTER_KEYS_API, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: { code, code_verifier: verifier, code_challenge_method: "S256" },
                    timeout: 15_000
                })
                const apiKey = typeof data?.key === "string" ? data.key.trim() : ""
                if (!apiKey) {
                    res.writeHead(500, { "content-type": "text/html" })
                    res.end("<html><body><h2>Could not retrieve key</h2><p>Return to My Worship and paste a key manually.</p></body></html>")
                    return finish({ ok: false, error: "OpenRouter did not return a key. Paste your key manually." })
                }

                const saved = await setAiKey({ providerId: "openrouter", key: apiKey })
                res.writeHead(saved.ok ? 200 : 500, { "content-type": "text/html" })
                res.end(
                    saved.ok
                        ? "<html><body><h2>Connected to My Worship</h2><p>You can close this tab and return to My Worship.</p></body></html>"
                        : `<html><body><h2>Could not save key</h2><p>${escapeHtml(saved.error || "Unknown error")}</p></body></html>`
                )
                finish(saved)
            } catch (err: any) {
                res.writeHead(500, { "content-type": "text/html" })
                res.end("<html><body><h2>Connection failed</h2><p>Return to My Worship and paste a key manually.</p></body></html>")
                finish({ ok: false, error: err?.message || "OpenRouter sign-in failed. Paste your key manually." })
            }
        })

        server.on("error", () => finish({ ok: false, error: "Could not start local callback server. Paste your key manually." }))

        server.listen(0, "127.0.0.1", () => {
            const addr = server.address()
            if (!addr || typeof addr === "string") return finish({ ok: false, error: "Could not bind loopback port." })

            const callbackUrl = `http://localhost:${addr.port}/callback`
            const authUrl = `${OPENROUTER_AUTH_URL}?callback_url=${encodeURIComponent(callbackUrl)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&state=${encodeURIComponent(state)}`

            timer = setTimeout(() => finish({ ok: false, error: "Sign-in timed out. You can paste an OpenRouter key instead." }), OAUTH_TIMEOUT_MS)
            shell.openExternal(authUrl).catch(() => finish({ ok: false, error: "Could not open browser. Paste your key manually." }))
        })
    })
}
