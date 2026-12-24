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
