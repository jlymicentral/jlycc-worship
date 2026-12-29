import type { Overlay, Template } from "../../types/Show"

// Built-in scrolling ticker overlay preset (bottom bar marquee).
export function buildScrollingTickerOverlay(text = "Welcome to Worship · Announcements & Upcoming Events"): Overlay {
    return {
        isDefault: true,
        name: "Scrolling Ticker",
        color: "#0ea5e9",
        category: "notice",
        items: [
            {
                style: "top: 970px;left: 0px;width: 1920px;height: 90px;background-color: rgba(11, 14, 20, 0.88);padding: 12px 24px;",
                align: "align-items: center;",
                scrolling: { type: "right_left", speed: 1 },
                lines: [
                    {
                        align: "text-align: left;",
                        text: [{ value: text, style: "font-size: 46px;font-weight: 600;color: #ffffff;" }]
                    }
                ]
            }
        ]
    }
}

// One-click Camera + Bible 50/50 split layout preset (left: camera/video area, right: Scripture panel).
export function buildCameraBibleSplitTemplate(): Template {
    return {
        isDefault: true,
        name: "Camera + Bible Split",
        color: "#14b8a6",
        category: "scripture",
        items: [
            {
                type: "media",
                style: "top: 0px;left: 0px;width: 960px;height: 1080px;background-color: rgba(0, 0, 0, 0.25);"
            },
            {
                style: "top: 60px;left: 990px;width: 880px;height: 960px;background-color: rgba(11, 14, 20, 0.86);border-radius: 20px;padding: 36px;",
                align: "align-items: center;",
                textFit: "shrinkToFit",
                lines: [
                    {
                        align: "text-align: left;",
                        text: [{ value: "Scripture", style: "font-size: 62px;font-weight: 600;color: #ffffff;" }]
                    }
                ]
            }
        ]
    }
}
