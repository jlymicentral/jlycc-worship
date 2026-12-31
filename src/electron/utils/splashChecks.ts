// The startup checklist on the loading window. Real checks only, run beside the startup: nothing waits for them.
import fs from "fs"

export interface SplashCheck {
    label: string
    ok: boolean
}

export interface SplashSources {
    showsFolder: () => string
    bibleIndex: string
    screens: () => number
    ndi: () => boolean
}

const count = (value: number, word: string) => `${value} ${word}${value === 1 ? "" : "s"}`

export async function runSplashChecks(sources: SplashSources, report: (check: SplashCheck, done: number, total: number) => void) {
    const checks: [string, () => Promise<SplashCheck> | SplashCheck][] = [
        ["Songs and shows", async () => ({ label: `${count((await fs.promises.readdir(sources.showsFolder())).filter((a) => a.endsWith(".show")).length, "show")} found`, ok: true })],
        [
            "Bibles",
            async () => {
                const total = JSON.parse(await fs.promises.readFile(sources.bibleIndex, "utf8")).bibles?.length || 0
                return { label: `${count(total, "Bible")} built in`, ok: total > 0 }
            }
        ],
        ["Screens", () => ({ label: `${count(sources.screens(), "screen")} connected`, ok: sources.screens() > 0 })],
        ["NDI", () => (sources.ndi() ? { label: "NDI ready", ok: true } : { label: "NDI not available on this computer", ok: false })]
    ]

    let done = 0
    for (const [name, check] of checks) {
        let result: SplashCheck
        try {
            result = await check()
        } catch {
            result = { label: `${name}: could not check`, ok: false }
        }
        report(result, ++done, checks.length)
    }
}
