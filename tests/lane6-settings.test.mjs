import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")

test("Settings.svelte renders EW modal rail, inner tabs, mini preview, OK/Cancel, and no FreeShow/EasyWorship branding", () => {
    const src = fs.readFileSync(path.join(ROOT, "src/frontend/components/settings/Settings.svelte"), "utf8")
    for (const label of [
        "Main Output",
        "Alternate Output",
        "Foldback",
        "Service Intervals",
        "Slide Labels",
        "Advanced",
        "Listen",
        "Share",
        "AI",
        "Remote",
        "General",
        "Song",
        "Scripture",
        "Presentations",
        "Transitions",
        "Alerts",
        "Preview Output"
    ]) {
        assert.ok(src.includes(`"${label}"`) || src.includes(label), `Missing label: ${label}`)
    }
    assert.ok(src.includes(">OK<"), "Missing OK button")
    assert.ok(src.includes(">Cancel<"), "Missing Cancel button")
    assert.ok(src.includes("<Outputs />"), "Must map to Outputs component")
    assert.ok(src.includes("<Connection />"), "Must map to Connection component")
    assert.ok(src.includes("<SmartSettings />"), "Must map to SmartSettings component")
    assert.ok(src.includes("TODO(lane-"), "Placeholder pages must include TODO(lane-N) comments")
    assert.equal(/freeshow|easyworship/i.test(src), false, "No FreeShow/EasyWorship text in Settings.svelte")
})
