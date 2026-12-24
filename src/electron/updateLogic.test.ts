import { describe, expect, it } from "vitest"
import { hasAlertsUpdate, isNewerVersion, parseReleaseNotes, updateActionKind, updateMode } from "./updateLogic"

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
})
