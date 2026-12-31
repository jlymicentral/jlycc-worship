import type { Item } from "../../../../types/Show"

// a long verse shrinks to stay on screen, unless the theme's text fit was set by hand ("none" included)
export function fitVerseText(items: Item[]) {
    items.forEach((item) => {
        const text = (item.lines || []).flatMap((line) => line.text || []).map((part) => part.value || "")
        if (!/\{scripture\d?_text\}/.test(text.join(""))) return
        item.scriptureText = true // for word highlighting
        item.textFit ||= "shrinkToFit"
    })
}
