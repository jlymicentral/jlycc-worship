import { get } from "svelte/store"
import type { Item, Slide } from "../../types/Show"
import { getItemText } from "../components/edit/scripts/textStyle"
import { _show } from "../components/helpers/shows"
import { getFirstActiveOutput, getFirstOutput } from "../components/helpers/output"
import { blackoutActive } from "../components/output/failSafe"
import { outputs, overlays, serverData, showsCache, version } from "../stores"
import { preacherAction, preacherBlock } from "./preacher"

// the door (PIN, lockout, late taps) is checked in electron/servers.ts before anything arrives here
export const receiveCONTROLLER = {
    ACTION: async (msg: any) => {
        const notice = await preacherAction(msg.data?.id)
        return { id: msg.id, channel: "GET_OUTPUT_ID", data: { ...getControllerState(), notice } }
    },
    GET_OUTPUT_ID: () => {
        return { channel: "GET_OUTPUT_ID", data: getControllerState() }
    }
}

function formatItemsPreview(items: Item[] | undefined): string {
    if (!Array.isArray(items) || !items.length) return ""
    return items
        .map((item) => getItemText(item))
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim()
}

function formatSlidePreview(slide: Slide | null | undefined): string {
    return formatItemsPreview(slide?.items)
}

export function getControllerState() {
    const outputsStore = get(outputs) || {}
    const outputId = get(serverData)?.output_stream?.outputId || getFirstActiveOutput()?.id || getFirstOutput()?.id || ""
    const output = (outputId && outputsStore[outputId]) || getFirstActiveOutput() || getFirstOutput()
    const out = output?.out

    const outSlide = out?.slide || null
    const hasSlide = !!outSlide
    const hasBackground = !!out?.background
    const activeOverlayIds = Array.isArray(out?.overlays) ? out.overlays : []
    const overlaysStore = get(overlays) || {}
    const logo = activeOverlayIds.some((id) => overlaysStore[id]?.name?.toLowerCase().includes("logo"))
    const hasOverlays = activeOverlayIds.length > 0
    const hasEffects = !!out?.effects?.length
    const cleared = !hasSlide && !hasBackground && !hasOverlays && !hasEffects
    const black = get(blackoutActive) || (!!output?.active && cleared)

    let showTitle = ""
    let slideIndex = -1
    let slideTotal = 0
    let slideText = ""
    let nextSlideText = ""

    if (outSlide) {
        if (outSlide.id === "temp") {
            showTitle = outSlide.name || outSlide.attributionString || "Scripture"
            slideText = formatItemsPreview(outSlide.tempItems)
            nextSlideText = formatItemsPreview(outSlide.nextSlides?.[0])
            slideIndex = 0
            slideTotal = 1 + (outSlide.nextSlides?.length || 0)
        } else if (outSlide.id) {
            const show = get(showsCache)[outSlide.id] || _show(outSlide.id).get()
            showTitle = show?.name || outSlide.name || ""

            const layoutId = outSlide.layout || show?.settings?.activeLayout
            const layoutRef = layoutId ? _show(outSlide.id).layouts([layoutId]).ref()[0] || [] : []

            if (layoutRef.length) {
                slideTotal = layoutRef.length
                slideIndex = typeof outSlide.index === "number" ? outSlide.index : 0

                const currentRef = layoutRef[slideIndex]
                slideText = formatSlidePreview(currentRef ? show?.slides?.[currentRef.id] : null)

                let nextIdx = slideIndex + 1
                while (nextIdx < layoutRef.length && layoutRef[nextIdx]?.data?.disabled) nextIdx++
                const nextRef = layoutRef[nextIdx]
                nextSlideText = formatSlidePreview(nextRef ? show?.slides?.[nextRef.id] : null)
            } else if (typeof outSlide.pages === "number") {
                slideTotal = outSlide.pages
                slideIndex = typeof outSlide.page === "number" ? outSlide.page : 0
            }
        }
    }

    return {
        outputId,
        appName: "My Worship",
        appVersion: get(version) || "",
        live: hasSlide,
        black,
        logo,
        cleared,
        showTitle,
        slideIndex,
        slideTotal,
        slideText,
        nextSlideText,
        blocked: preacherBlock()
    }
}

// export async function sendBackgroundToController(outputId: string, updater = get(outputs)) {
//     let currentOutput = updater[outputId]?.out
//     let path = currentOutput?.background?.path || ""

//     if (!path) {
//         send(CONTROLLER, ["BACKGROUND"], { path: "" })
//         return
//     }

//     let base64path = await getBase64Path(path)

//     let bg = clone({ path: base64path, mediaStyle: get(media)[path] || {} })

//     send(CONTROLLER, ["BACKGROUND"], bg)
//     return
// }
