import { get } from "svelte/store"
import type { Item, Slide } from "../../types/Show"
import { ensureDrawSettings } from "../components/draw/drawSettings"
import { getItemText } from "../components/edit/scripts/textStyle"
import { getFirstActiveOutput, getFirstOutput, getOutputResolution } from "../components/helpers/output"
import { OutputHelper } from "../components/helpers/OutputHelper"
import { _show } from "../components/helpers/shows"
import { clearAll, clearSlide } from "../components/output/clear"
import { blackoutActive } from "../components/output/failSafe"
import { outputs, overlays, paintCache, serverData, showsCache, version } from "../stores"
import { draw, drawSettings, drawTool } from "./../stores"

let justCleared: NodeJS.Timeout | null = null
export const receiveCONTROLLER = {
    ACTION: ({ data }) => {
        const actions = {
            next: () => OutputHelper.advanceOutputs("next"),
            previous: () => OutputHelper.advanceOutputs("previous"),
            clear: () => {
                if (justCleared) {
                    clearTimeout(justCleared)
                    justCleared = null
                    clearAll()
                    return
                }

                clearSlide()
                justCleared = setTimeout(() => (justCleared = null), 2000)
            },
            clear_painting: () => clearPainting()
        }

        if (actions[data.id]) actions[data.id]()

        if (data.id !== "clear" && justCleared) {
            clearTimeout(justCleared)
            justCleared = null
        }
    },
    FOCUS: ({ data }) => {
        if (!data.offset) {
            draw.set(null)
            if (data.tool !== undefined) drawTool.set(data.tool || "focus")
            return
        }

        const outputId = getFirstActiveOutput()?.id || ""
        const resolution = getOutputResolution(outputId, get(outputs), true)
        data.offset.x *= resolution.width
        data.offset.y *= resolution.height

        const tool = data.tool || "focus"
        ensureDrawSettings(tool)
        const settings = get(drawSettings)[tool]
        if (settings && (tool === "pointer" || tool === "focus")) {
            data.offset.x -= settings.size / 2
            data.offset.y -= settings.size / 2
        }

        draw.set(data.offset)
        drawTool.set(tool)

        if (tool === "paint") paintCache.set([{ x: 0, y: 0, size: 0, color: "#ffffff" }])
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
        nextSlideText
    }
}

function clearPainting() {
    paintCache.set([])

    drawSettings.update((a) => {
        if (!a.paint) a.paint = { color: "#ffffff", size: 10, threed: false, dots: false, hold: true }
        a.paint.clear = true
        return a
    })
    setTimeout(() => {
        drawSettings.update((a) => {
            delete a.paint.clear
            return a
        })
    }, 50)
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
