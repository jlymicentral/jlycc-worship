import assert from "node:assert/strict"
import { createRequire } from "node:module"
import test from "node:test"
import {
    HARD_EXPIRY_MS,
    buildSecurityHeaders,
    buildTailscaleFunnelInfo,
    createShareRecord,
    escapeHtml,
    escapeJsonForScript,
    formatRemaining,
    hashPresenterToken,
    isShareExpired,
    renderPresenterHtml,
    verifyPresenterToken
} from "../src/electron/presenter/presenterShare.ts"

const require = createRequire(import.meta.url)
const { createPresenterServer } = require("../build/electron/presenter/presenterServer.js")

test("token hashing stores only SHA-256 hash and verifies with timingSafeEqual", () => {
    const now = 1_700_000_000_000
    const { record, rawToken } = createShareRecord({ label: "Sunday Preacher", expiresInHours: 24 }, now)
    assert.ok(rawToken.length >= 20)
    assert.equal(record.tokenHash, hashPresenterToken(rawToken))
    assert.ok(!JSON.stringify(record).includes(rawToken), "raw token must never be stored in record")
    assert.equal(verifyPresenterToken(rawToken, record.tokenHash), true)
    assert.equal(verifyPresenterToken(rawToken + "x", record.tokenHash), false)
    assert.equal(verifyPresenterToken("../../etc/passwd", record.tokenHash), false)
    assert.equal(verifyPresenterToken("", record.tokenHash), false)
})

test("expiry clamps to 96h max and respects revoke", () => {
    const now = 1_700_000_000_000
    const { record } = createShareRecord({ label: "Long", expiresInHours: 999 }, now)
    assert.equal(record.expiresAt, now + HARD_EXPIRY_MS)
    assert.equal(isShareExpired(record, now + HARD_EXPIRY_MS - 1), false)
    assert.equal(isShareExpired(record, now + HARD_EXPIRY_MS), true)
    assert.equal(formatRemaining(record.expiresAt, now + HARD_EXPIRY_MS), "expired")
    assert.match(formatRemaining(record.expiresAt, now), /^expires in 4d/)

    const revoked = { ...record, revokedAt: now + 1000 }
    assert.equal(isShareExpired(revoked, now + 2000), true)
})

test("escapeHtml, escapeJsonForScript, and renderPresenterHtml neutralize XSS payloads", () => {
    const evil = `</script><img src=x onerror="alert('xss')">&`
    assert.equal(escapeHtml(evil), "&lt;/script&gt;&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;")
    const json = escapeJsonForScript({ a: evil })
    assert.ok(!json.includes("</script>"))
    assert.ok(!json.includes("<img"))

    const html = renderPresenterHtml(
        {
            label: evil,
            remainingText: "expires in 2h",
            live: {
                title: evil,
                currentSlide: evil,
                nextSlide: evil,
                itemText: evil,
                slideIndex: 0,
                totalSlides: 2,
                updatedAt: Date.now()
            }
        },
        "abc123token",
        "testnonce"
    )
    assert.ok(!html.includes("<img src=x"))
    assert.ok(html.includes("&lt;img src=x"))
    assert.ok(!/https?:\/\//i.test(html), "presenter page must make zero external requests")
})

test("tailscale funnel builder scopes command to presenter port only", () => {
    const info = buildTailscaleFunnelInfo(8785)
    assert.equal(info.enableCmd, "tailscale funnel --bg 8785")
    assert.equal(info.disableCmd, "tailscale funnel --bg off")
    assert.equal(info.statusCmd, "tailscale funnel status")
})

test("presenter server enforces CSP headers, isolation, revoke, and bad-token lockout", async () => {
    const srv = createPresenterServer({ host: "127.0.0.1", port: 0, badTokenMaxAttempts: 3, badTokenLockoutMs: 60_000 })
    const addr = await srv.start(0)
    const base = `http://${addr.host}:${addr.port}`

    try {
        // Health OK
        const h = await fetch(`${base}/health`)
        assert.equal(h.status, 200)
        const headers = buildSecurityHeaders("abc")
        assert.equal(h.headers.get("x-content-type-options"), headers["X-Content-Type-Options"])
        assert.equal(h.headers.get("x-frame-options"), "DENY")
        assert.equal(h.headers.get("referrer-policy"), "no-referrer")
        assert.equal(h.headers.get("cache-control"), "no-store")
        assert.match(h.headers.get("content-security-policy") || "", /default-src 'none'/)

        // Isolated router blocks non-/p/ paths
        const blocked = await fetch(`${base}/api/actions`)
        assert.equal(blocked.status, 403)

        // Create link + push live XSS-bearing slide
        const link = srv.createLink({ label: "Preacher <b>1</b>", expiresInHours: 12 })
        srv.updateLive({
            title: "John 3:16",
            currentSlide: "For God so loved the world <script>alert(1)</script>",
            nextSlide: "That He gave His only begotten Son",
            itemText: "John 3:16 full text",
            slideIndex: 0,
            totalSlides: 2
        })

        // Fetch HTML page
        const pageRes = await fetch(link.url)
        assert.equal(pageRes.status, 200)
        assert.match(pageRes.headers.get("content-security-policy") || "", /script-src 'nonce-/)
        const html = await pageRes.text()
        assert.ok(html.includes("John 3:16"))
        assert.ok(!html.includes("<script>alert(1)</script>"))
        assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"))

        // Fetch JSON state
        const stateRes = await fetch(`${link.url}/state`)
        assert.equal(stateRes.status, 200)
        const stateJson = await stateRes.json()
        assert.equal(stateJson.state.live.title, "John 3:16")

        // Revoke -> 410
        assert.equal(srv.revokeLink(link.id), true)
        const revokedRes = await fetch(link.url)
        assert.equal(revokedRes.status, 410)

        // Bad token lockout -> 404, 404, 429
        assert.equal((await fetch(`${base}/p/badtoken1`)).status, 404)
        assert.equal((await fetch(`${base}/p/badtoken2`)).status, 404)
        assert.equal((await fetch(`${base}/p/badtoken3`)).status, 429)
    } finally {
        await srv.stop()
    }
})
