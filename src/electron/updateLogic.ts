// Pure update decisions, shared by the updater and its unit tests.

export type UpdateMode = "skip" | "auto" | "notify"

function parse(version: string | undefined) {
    const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(version ?? "").trim())
    return m ? m.slice(1).map(Number) : null
}

// strict x.y.z only: prerelease or malformed tags never trigger a notice
export function isNewerVersion(tag: string | undefined, current: string) {
    const a = parse(tag)
    const b = parse(current)
    if (!a || !b) return false
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
    return false
}

// "auto": electron-updater downloads + installs on quit (Windows NSIS, Linux AppImage).
// "notify": banner + link only (ad-hoc signed Mac, deb needs root to install).
export function updateMode({ isPackaged, platform, enabled, appImage }: { isPackaged: boolean; platform: string; enabled: boolean; appImage: boolean }): UpdateMode {
    if (!isPackaged || !enabled) return "skip"
    if (platform === "win32") return "auto"
    if (platform === "linux") return appImage ? "auto" : "notify"
    if (platform === "darwin") return "notify"
    return "skip"
}

// streaming counts as live even with the output windows closed and cleared
export function isStreaming(outputs: { [key: string]: any }): boolean {
    return Object.values(outputs || {}).some((o) => !!o?.rtmpData?.streaming || !!o?.webrtcData?.streaming)
}

export function hasAlertsUpdate(status: { state?: string } | null | undefined): boolean {
    return status?.state === "available" || status?.state === "downloaded"
}

export type UpdateActionKind = "open-url" | "download" | "ready" | "none"

export function updateActionKind(status: { state?: string; url?: string } | null | undefined): UpdateActionKind {
    if (status?.state === "downloaded") return "ready"
    if (status?.state === "available") return status.url ? "open-url" : "download"
    return "none"
}

const ENTITIES: { [key: string]: string } = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " }

// GitHub release notes arrive as HTML: the result is plain text, only ever rendered as text
const toText = (html: string) =>
    html
        .replace(/<(?:br|\/p|\/li|\/h\d|\/div)\b[^>]*>/gi, "\n")
        .replace(/<!--[\s\S]*?-->|<\/?[a-z][^>]*>/gi, "")
        .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name) => ENTITIES[name])

export function parseReleaseNotes(raw: unknown, maxLines = 5): string[] {
    const text = typeof raw === "string" ? raw : Array.isArray(raw) ? raw.map((x: any) => (typeof x === "string" ? x : x?.note || "")).join("\n") : ""
    return toText(text)
        .split(/\r?\n/)
        .map((l) =>
            l
                .replace(/\s+by @\S+(\s+in\s+\S+)?\s*$/i, "")
                .replace(/https?:\/\/\S+/g, "")
                .replace(/^\s*(?:[-*•]+|\d+\.)\s*/, "")
                .replace(/^#+\s*/, "")
                .trim()
        )
        .filter((l) => l.length > 0 && !/^(full changelog\b|what's changed$|new contributors$)/i.test(l))
        .slice(0, maxLines)
}

// idle: dialog. Live: the toolbar badge only, also after the output is cleared.
export type UpdatePromptDecision = "dialog" | "badge" | "nothing"

export function updatePromptDecision({ updateState, version, outputLive, answeredThisSession, badgedThisSession }: { updateState?: string; version?: string; outputLive: boolean; answeredThisSession: boolean; badgedThisSession: boolean }): UpdatePromptDecision {
    if (!hasAlertsUpdate({ state: updateState }) || !version) return "nothing"
    if (answeredThisSession || badgedThisSession) return "nothing"
    return outputLive ? "badge" : "dialog"
}

export function shouldAutoInstallOnQuit({ enabled, consent, mode }: { enabled: boolean; consent: boolean; mode: UpdateMode }): boolean {
    return enabled && consent && mode === "auto"
}

export type ConfirmUpdateAction = "open-url" | "quit-and-install" | "download-and-install" | "defer-live" | "none"

export function confirmUpdateAction({ mode, outputLive, state }: { mode: UpdateMode; outputLive: boolean; state?: string }): ConfirmUpdateAction {
    if (mode === "notify") return state === "available" || state === "downloaded" ? "open-url" : "none"
    if (mode !== "auto") return "none"
    if (outputLive) return state === "available" || state === "downloaded" ? "defer-live" : "none"
    if (state === "downloaded") return "quit-and-install"
    if (state === "available") return "download-and-install"
    return "none"
}

export function updateReadyText(version: string | undefined, consent: boolean): string {
    const v = version ? `v${version} - ` : ""
    return consent ? `Update ready: ${v}installs when you close My Worship` : `Update ready: ${v}open Alerts to install`
}

export function updateLiveHintText(consent: boolean): string {
    return consent ? "Output is live - will install when you close" : "Output is live - stop Live to update"
}

export type UpdatePreference = "automatic" | "notify" | "off"

export function updatePreferenceFromFlags(autoUpdate: boolean, autoUpdateConsent: boolean): UpdatePreference {
    if (!autoUpdate) return "off"
    return autoUpdateConsent ? "automatic" : "notify"
}

export function flagsFromUpdatePreference(pref: UpdatePreference): { autoUpdate: boolean; autoUpdateConsent: boolean } {
    if (pref === "automatic") return { autoUpdate: true, autoUpdateConsent: true }
    if (pref === "notify") return { autoUpdate: true, autoUpdateConsent: false }
    return { autoUpdate: false, autoUpdateConsent: false }
}

export function formatCheckedTime(checkedAt: number): string {
    const d = new Date(checkedAt)
    const hh = String(d.getHours()).padStart(2, "0")
    const mm = String(d.getMinutes()).padStart(2, "0")
    return `${hh}:${mm}`
}

export function formatUpdateCheckStatus(status: { state?: string; version?: string; message?: string; checkedAt?: number; progress?: number; url?: string } | null | undefined, pref: UpdatePreference): string {
    if (pref === "off") return "Automatic update checks are off."
    const state = status?.state || "idle"
    if (state === "checking") return "Checking for updates..."
    if (state === "error") return status?.message || "Could not check for updates."
    if (state === "downloaded") return updateReadyText(status?.version, pref === "automatic")
    if (state === "available") {
        const v = status?.version ? ` v${status.version}` : ""
        if (status?.url) return `Update${v} available.`
        if (typeof status?.progress === "number") return `Downloading update${v} (${status.progress}%)...`
        return pref === "automatic" ? `Downloading update${v}...` : `Update${v} available.`
    }
    if (typeof status?.checkedAt === "number") return `Up to date. Checked at ${formatCheckedTime(status.checkedAt)}.`
    return "Up to date."
}
