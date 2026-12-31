// The in-app song search: the site runs in its own sandboxed view and the operator selects the lyrics.
// Nothing is read from a page except the selection, on the operator's click.
import { BrowserWindow, session, shell, WebContentsView } from "electron"
import { isDuckDuckGoChallenge, siteAllows, songPageMeta, songSite } from "../../types/SongSites"
import { keepLowWhileLive } from "./liveVolume"

export type SongSelection = { text: string; title: string; artist: string }

const BAR = 52
const bar = (name: string, message = "") =>
    `data:text/html;charset=utf-8,${encodeURIComponent(`<style>body{margin:0;height:${BAR}px;display:flex;align-items:center;gap:10px;padding:0 10px;font:13px sans-serif;background:#1c1f27;color:#eee}a{padding:7px 12px;border-radius:5px;background:#353a47;color:#eee;text-decoration:none;font-weight:bold;white-space:nowrap}a.use{background:#e8456b}span{overflow:hidden;white-space:nowrap}</style><a href="https://toolbar.invalid/back">&#8592;</a><a class="use" href="https://toolbar.invalid/use">Use selection</a><a href="https://toolbar.invalid/browser">Open in browser</a><span>${message || `${name}: select the lyrics, then Use selection. Page not working? Open in browser, copy, then Paste lyrics.`}</span>`)}`

let open: BrowserWindow | null = null

export function openSongSearch(siteId: string, query: string, parent: BrowserWindow | null, isLive: () => boolean, onSelection: (selection: SongSelection) => void) {
    const site = songSite(siteId)
    if (!site) return
    open?.close()

    const win = new BrowserWindow({ width: 1100, height: 800, parent: parent || undefined, title: `Song search: ${site.name}`, autoHideMenuBar: true, backgroundColor: "#1c1f27", webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
    open = win

    const partition = session.fromPartition("persist:songsearch")
    partition.setPermissionRequestHandler((_contents, _permission, allow) => allow(false))
    partition.removeAllListeners("will-download")
    partition.on("will-download", (e) => e.preventDefault())

    const view = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, session: partition } })
    win.contentView.addChildView(view)
    const layout = () => {
        const [width, height] = win.getContentSize()
        view.setBounds({ x: 0, y: BAR, width, height: height - BAR })
    }
    layout()
    win.on("resize", layout)

    const page = view.webContents
    const guard = (e: { preventDefault: () => void }, url: string) => {
        if (!siteAllows(site.id, url)) e.preventDefault()
    }
    page.on("will-navigate", guard)
    page.on("will-frame-navigate", (details) => guard(details, details.url))
    page.on("will-redirect", (e, url) => guard(e, url))
    // block subframes (e.g. YouTube or ad embeds) to any other host
    partition.webRequest.onBeforeRequest({ urls: ["*://*/*"], types: ["subFrame"] }, (details, callback) => {
        callback({ cancel: !siteAllows(site.id, details.url) })
    })
    // never a second window: a link of the same site opens here
    page.setWindowOpenHandler(({ url }) => {
        if (siteAllows(site.id, url)) void page.loadURL(url).catch(() => {})
        return { action: "deny" }
    })

    const say = (message: string) => void win.loadURL(bar(site.name, message)).catch(() => {})
    page.on("did-finish-load", async () => {
        if (!page.getURL().startsWith("https://html.duckduckgo.com/")) return
        const snippet = String((await page.executeJavaScript("document.title + '\\n' + (document.body?.innerText || '').slice(0, 600)").catch(() => "")) || "")
        if (!win.isDestroyed() && isDuckDuckGoChallenge(snippet)) say("DuckDuckGo asked for a bot check. Click Open in browser, copy the lyrics, then Paste lyrics.")
    })
    win.webContents.on("will-navigate", async (e, url) => {
        e.preventDefault()
        if (url.endsWith("/back")) return page.navigationHistory.goBack()
        if (url.endsWith("/browser")) return void (siteAllows(site.id, page.getURL()) && shell.openExternal(page.getURL()))

        const text = String((await page.executeJavaScript("String(window.getSelection())").catch(() => "")) || "")
            .replace(/\r\n?/g, "\n")
            .trim()
        if (!text) return say("Nothing is selected. Drag over the lyrics first.")
        onSelection({ text, ...songPageMeta(site.id, page.getTitle()) })
        win.close()
    })

    const stopVolume = keepLowWhileLive(page, isLive)
    win.on("closed", () => {
        stopVolume()
        // closing the view's page stops its sound
        if (!page.isDestroyed()) page.close()
        if (open === win) {
            partition.webRequest.onBeforeRequest(null)
            open = null
        }
    })

    say("")
    void page.loadURL(site.search + encodeURIComponent(query)).catch(() => {})
}
