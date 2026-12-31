import type { Overlay } from "../../types/Show"
import { buildScrollingTickerOverlay } from "./worshipPresets"

export const NURSERY_ALERT_OVERLAY_ID = "nursery_alert"

export function formatNurseryAlertText(rawCode: string, customPrefix = ""): string {
    const code = String(rawCode || "")
        .trim()
        .slice(0, 40)
    if (!code) return ""
    const prefix = String(customPrefix || "").trim()
    if (prefix) return `${prefix}: ${code}`
    return `Nursery #${code} — Please see the nursery`
}

export function buildNurseryAlertOverlay(rawCode: string, customPrefix = ""): Overlay | null {
    const text = formatNurseryAlertText(rawCode, customPrefix)
    if (!text) return null
    return {
        isDefault: true,
        name: "Nursery Alert",
        color: "#f59e0b",
        category: "notice",
        items: [
            {
                style: "top: 930px;left: 1180px;width: 700px;height: 110px;background-color: rgba(15, 23, 42, 0.94);border: 3px solid #f59e0b;border-radius: 14px;padding: 16px 24px;",
                align: "align-items: center;",
                textFit: "shrinkToFit",
                lines: [
                    {
                        align: "text-align: center;",
                        text: [{ value: text, style: "font-size: 42px;font-weight: 700;color: #fef3c7;" }]
                    }
                ]
            }
        ]
    }
}

export function pushNurseryQueue(queue: string[], rawCode: string, max = 8): string[] {
    const code = String(rawCode || "")
        .trim()
        .slice(0, 40)
    if (!code) return queue
    return [code, ...queue.filter((c) => c !== code)].slice(0, max)
}

export const TYPED_ALERT_OVERLAY_ID = "typed_alert"

/** A message of the operator's own, scrolling along the bottom until it is cleared. */
export function buildTypedAlertOverlay(rawText: string): Overlay | null {
    const text = String(rawText || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 200)
    if (!text) return null
    return { ...buildScrollingTickerOverlay(text), name: "Alert Message" }
}
