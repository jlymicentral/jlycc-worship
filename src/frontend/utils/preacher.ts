import { get, writable } from "svelte/store"
import { Main } from "../../types/IPC/Main"
import { bibleFastStepLive } from "../components/drawer/bible/bibleFast"
import { getAllActiveOutputIds } from "../components/helpers/output"
import { OutputHelper } from "../components/helpers/OutputHelper"
import { clearSlide } from "../components/output/clear"
import { sendMain } from "../IPC/main"
import { disabledServers, outLocked, outputs, serverData, showsCache } from "../stores"

// The Preacher view only moves what the operator handed over: that show, or that Bible chapter.
export const preacherHeld = writable<{ key: string; name: string } | null>(null)

const onScreen = (): any => getAllActiveOutputIds().map((id) => (get(outputs) as any)[id]?.out?.slide).find(Boolean) || null

function liveKey(slide: any): string {
    if (!slide) return ""
    if (slide.id !== "temp") return slide.id ? `show:${slide.id}` : ""

    const reference = slide.scripture?.reference
    return reference ? `bible:${slide.scripture.id}:${reference.book}:${reference.chapters?.[0]}` : ""
}

export function handOver() {
    const slide = onScreen()
    const key = liveKey(slide)
    const name = slide?.id === "temp" ? "the Bible chapter on screen" : (get(showsCache) as any)[slide?.id]?.name || "what is on screen"
    preacherHeld.set(key ? { key, name } : null)
}

export const revoke = () => preacherHeld.set(null)

// "" when the Preacher view may act, else what to tell them
export function preacherBlock(): string {
    const held = get(preacherHeld)
    if (!held) return "Waiting for the operator to hand over control."

    const slide = onScreen()
    if (!slide) return "The screen is cleared. Ask the operator to put it back."
    return liveKey(slide) === held.key ? "" : "The operator has something else on screen."
}

export async function preacherAction(action: string): Promise<string> {
    const blocked = preacherBlock()
    if (blocked) return blocked
    if (get(outLocked)) return "The operator has locked the screen."

    if (action === "clear") {
        clearSlide()
        return ""
    }

    const next = action === "next"
    const slide = onScreen()
    let moved = false
    if (slide.id === "temp") moved = await bibleFastStepLive(slide.scripture, next ? 1 : -1)
    else getAllActiveOutputIds().forEach((id) => (moved = OutputHelper.stepWithinShow(id, next) || moved))

    if (moved) return ""
    const unit = slide.id === "temp" ? "verse of the chapter" : "slide"
    return `This is the ${next ? "last" : "first"} ${unit}.`
}

export const newPin = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0")

export function setPin(pin = newPin()) {
    serverData.update((a) => ({ ...a, controller: { ...a.controller, pin } }))
    sendMain(Main.SERVER_DATA, get(serverData))
}

export function initPreacher() {
    serverData.subscribe((data: any) => {
        if (!data?.controller?.pin) setPin()
    })

    // switching the Preacher view on hands over what is live at that moment
    let wasOn = get(disabledServers).controller === false
    disabledServers.subscribe((disabled: any) => {
        const on = disabled.controller === false
        if (on === wasOn) return
        wasOn = on
        if (on) handOver()
        else revoke()
    })
}
