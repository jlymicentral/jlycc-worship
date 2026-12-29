import { describe, expect, it } from "vitest"
import { confirmUpdateAction, flagsFromUpdatePreference, formatCheckedTime, formatUpdateCheckStatus, hasAlertsUpdate, isNewerVersion, isStreaming, parseReleaseNotes, shouldAutoInstallOnQuit, updateActionKind, updateLiveHintText, updateMode, updatePreferenceFromFlags, updatePromptDecision, updateReadyText } from "./updateLogic"

describe("isNewerVersion", () => {
    it("is true only for a strictly newer x.y.z tag", () => {
        expect(isNewerVersion("v0.5.3", "0.5.2")).toBe(true)
        expect(isNewerVersion("0.6.0", "0.5.9")).toBe(true)
        expect(isNewerVersion("v1.0.0", "0.10.10")).toBe(true)
        expect(isNewerVersion("v0.5.10", "0.5.9")).toBe(true) // numeric, not string compare
    })

    it("is false for equal or older", () => {
        expect(isNewerVersion("v0.5.2", "0.5.2")).toBe(false)
        expect(isNewerVersion("v0.5.1", "0.5.2")).toBe(false)
        expect(isNewerVersion("v0.4.99", "0.5.0")).toBe(false)
    })

    it("is false for prereleases and garbage tags", () => {
        expect(isNewerVersion("v0.6.0-beta.1", "0.5.2")).toBe(false)
        expect(isNewerVersion("latest", "0.5.2")).toBe(false)
        expect(isNewerVersion("", "0.5.2")).toBe(false)
        expect(isNewerVersion(undefined, "0.5.2")).toBe(false)
        expect(isNewerVersion("v1.2", "0.5.2")).toBe(false)
        expect(isNewerVersion("v9.9.9", "garbage")).toBe(false)
    })
})

describe("isStreaming", () => {
    it("is true when any output streams", () => {
        expect(isStreaming({ a: {}, b: { rtmpData: { streaming: true } } })).toBe(true)
        expect(isStreaming({ a: { webrtcData: { streaming: true } } })).toBe(true)
        expect(isStreaming({ a: { rtmpData: { streaming: false } } })).toBe(false)
    })
})

describe("updateMode", () => {
    const base = {
        isPackaged: true,
        platform: "win32",
        enabled: true,
        appImage: false
    }

    it("skips when unpackaged, setting off, or unknown platform", () => {
        expect(updateMode({ ...base, isPackaged: false })).toBe("skip")
        expect(updateMode({ ...base, enabled: false })).toBe("skip")
        expect(updateMode({ ...base, platform: "freebsd" })).toBe("skip")
    })

    it("auto-installs on Windows and Linux AppImage", () => {
        expect(updateMode(base)).toBe("auto")
        expect(updateMode({ ...base, platform: "linux", appImage: true })).toBe("auto")
    })

    it("only notifies on macOS and Linux deb (no silent install)", () => {
        expect(updateMode({ ...base, platform: "darwin" })).toBe("notify")
        expect(updateMode({ ...base, platform: "linux" })).toBe("notify")
    })
})

describe("Alerts update helpers", () => {
    it("shows badge/section only when available or downloaded", () => {
        expect(hasAlertsUpdate({ state: "idle" })).toBe(false)
        expect(hasAlertsUpdate({ state: "checking" })).toBe(false)
        expect(hasAlertsUpdate({ state: "error" })).toBe(false)
        expect(hasAlertsUpdate({ state: "available" })).toBe(true)
        expect(hasAlertsUpdate({ state: "downloaded" })).toBe(true)
    })

    it("picks open-url for notify platforms, download for auto platforms, ready when downloaded", () => {
        expect(updateActionKind({ state: "idle" })).toBe("none")
        expect(updateActionKind({ state: "available" })).toBe("download")
        expect(updateActionKind({ state: "available", url: "https://github.com/jlymicentral/jlycc-worship/releases/tag/v0.5.3" })).toBe("open-url")
        expect(updateActionKind({ state: "downloaded" })).toBe("ready")
    })

    it("extracts short bullet lines from release notes", () => {
        expect(parseReleaseNotes("## What's New\n- Auto-update support\n* Neon wordmark\nFull Changelog: https://example.com")).toEqual(["What's New", "Auto-update support", "Neon wordmark"])
        expect(parseReleaseNotes(undefined)).toEqual([])
    })

    it("requires consent + auto mode for install-on-quit and blocks live quitAndInstall", () => {
        expect(shouldAutoInstallOnQuit({ enabled: true, consent: true, mode: "auto" })).toBe(true)
        expect(shouldAutoInstallOnQuit({ enabled: true, consent: false, mode: "auto" })).toBe(false)
        expect(shouldAutoInstallOnQuit({ enabled: true, consent: true, mode: "notify" })).toBe(false)

        expect(confirmUpdateAction({ mode: "auto", outputLive: true, state: "downloaded" })).toBe("defer-live")
        expect(confirmUpdateAction({ mode: "auto", outputLive: false, state: "downloaded" })).toBe("quit-and-install")
        expect(confirmUpdateAction({ mode: "auto", outputLive: false, state: "available" })).toBe("download-and-install")
        expect(confirmUpdateAction({ mode: "notify", outputLive: true, state: "available" })).toBe("open-url")
        expect(confirmUpdateAction({ mode: "skip", outputLive: false, state: "available" })).toBe("none")
    })

    describe("updatePromptDecision", () => {
        const base = { updateState: "available", version: "0.5.3", outputLive: false, answeredThisSession: false, badgedThisSession: false }

        it("idle: shows the dialog for an available or downloaded update", () => {
            expect(updatePromptDecision(base)).toBe("dialog")
            expect(updatePromptDecision({ ...base, updateState: "downloaded" })).toBe("dialog")
        })

        it("live: badge only, then silence, also after the output is cleared", () => {
            expect(updatePromptDecision({ ...base, outputLive: true })).toBe("badge")
            expect(updatePromptDecision({ ...base, outputLive: true, badgedThisSession: true })).toBe("nothing")
            expect(updatePromptDecision({ ...base, outputLive: false, badgedThisSession: true })).toBe("nothing")
        })

        it("after Later: silent, idle or live", () => {
            expect(updatePromptDecision({ ...base, answeredThisSession: true })).toBe("nothing")
            expect(updatePromptDecision({ ...base, answeredThisSession: true, outputLive: true })).toBe("nothing")
        })

        it("after Update now: no new prompt, and the install rules decide", () => {
            expect(updatePromptDecision({ ...base, updateState: "downloaded", answeredThisSession: true })).toBe("nothing")
            expect(confirmUpdateAction({ mode: "auto", outputLive: false, state: "downloaded" })).toBe("quit-and-install")
            expect(confirmUpdateAction({ mode: "auto", outputLive: true, state: "downloaded" })).toBe("defer-live")
        })

        it("no update: nothing", () => {
            for (const updateState of ["idle", "checking", "error", undefined]) expect(updatePromptDecision({ ...base, updateState })).toBe("nothing")
            expect(updatePromptDecision({ ...base, version: "" })).toBe("nothing")
        })
    })

    it("formats ready and live-hint copy according to autoUpdateConsent", () => {
        expect(updateReadyText("0.5.3", false)).toBe("Update ready: v0.5.3 - open Alerts to install")
        expect(updateReadyText("0.5.3", true)).toBe("Update ready: v0.5.3 - installs when you close My Worship")
        expect(updateReadyText(undefined, false)).toBe("Update ready: open Alerts to install")
        expect(updateReadyText(undefined, true)).toBe("Update ready: installs when you close My Worship")
        expect(updateLiveHintText(false)).toBe("Output is live - stop Live to update")
        expect(updateLiveHintText(true)).toBe("Output is live - will install when you close")
    })

    it("maps UpdatePreference segmented modes cleanly to existing flags and formats status", () => {
        // Default existing settings (autoUpdate: true, autoUpdateConsent: false) map to Notify only
        expect(updatePreferenceFromFlags(true, false)).toBe("notify")
        expect(updatePreferenceFromFlags(true, true)).toBe("automatic")
        expect(updatePreferenceFromFlags(false, false)).toBe("off")
        expect(updatePreferenceFromFlags(false, true)).toBe("off")

        expect(flagsFromUpdatePreference("automatic")).toEqual({ autoUpdate: true, autoUpdateConsent: true })
        expect(flagsFromUpdatePreference("notify")).toEqual({ autoUpdate: true, autoUpdateConsent: false })
        expect(flagsFromUpdatePreference("off")).toEqual({ autoUpdate: false, autoUpdateConsent: false })

        // Off must resolve to skip mode so no checks ever run
        const offFlags = flagsFromUpdatePreference("off")
        expect(updateMode({ isPackaged: true, platform: "win32", enabled: offFlags.autoUpdate, appImage: false })).toBe("skip")
        expect(shouldAutoInstallOnQuit({ enabled: offFlags.autoUpdate, consent: offFlags.autoUpdateConsent, mode: "auto" })).toBe(false)

        const ts = new Date(2026, 11, 29, 9, 2, 0).getTime()
        expect(formatCheckedTime(ts)).toBe("09:02")
        expect(formatUpdateCheckStatus({ state: "idle" }, "notify")).toBe("Up to date.")
        expect(formatUpdateCheckStatus({ state: "idle", checkedAt: ts }, "notify")).toBe("Up to date. Checked at 09:02.")
        expect(formatUpdateCheckStatus({ state: "idle", checkedAt: ts }, "off")).toBe("Automatic update checks are off.")
        expect(formatUpdateCheckStatus({ state: "checking" }, "automatic")).toBe("Checking for updates...")
        expect(formatUpdateCheckStatus({ state: "available", version: "0.9.21", url: "https://example.com" }, "notify")).toBe("Update v0.9.21 available.")
        expect(formatUpdateCheckStatus({ state: "available", version: "0.9.21" }, "notify")).toBe("Update v0.9.21 available.")
        expect(formatUpdateCheckStatus({ state: "available", version: "0.9.21" }, "automatic")).toBe("Downloading update v0.9.21...")
        expect(formatUpdateCheckStatus({ state: "available", version: "0.9.21", progress: 42 }, "notify")).toBe("Downloading update v0.9.21 (42%)...")
        expect(formatUpdateCheckStatus({ state: "available", version: "0.9.21", progress: 42 }, "automatic")).toBe("Downloading update v0.9.21 (42%)...")
        expect(formatUpdateCheckStatus({ state: "downloaded", version: "0.9.20" }, "automatic")).toBe("Update ready: v0.9.20 - installs when you close My Worship")
        expect(formatUpdateCheckStatus({ state: "error" }, "notify")).toBe("Could not check for updates.")
    })
})
