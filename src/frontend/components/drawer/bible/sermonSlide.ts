import { uid } from "uid"
import { ShowObj } from "../../../classes/Show"
import { createCategory, setTempShows } from "../../../converters/importHelpers"
import { newToast } from "../../../utils/common"
import { DEFAULT_ITEM_STYLE } from "../../edit/scripts/itemHelpers"
import { checkName } from "../../helpers/show"

/** One slide from a line the preacher said, added to the service. Nothing goes on screen. */
export function makeSermonSlide(line: string) {
    const text = line.replace(/\s+/g, " ").trim()
    if (!text) return

    const id = uid()
    const layoutId = uid()
    const slideId = uid()
    const show = new ShowObj(false, createCategory("Sermon", "presentation"), layoutId)
    const words = text.split(" ")
    show.name = checkName(words.slice(0, 6).join(" ") + (words.length > 6 ? "…" : ""), id)
    show.slides = {
        [slideId]: {
            group: "",
            color: null,
            settings: {},
            notes: "",
            items: [{ style: DEFAULT_ITEM_STYLE, textFit: "shrinkToFit", lines: [{ align: "", text: [{ value: text, style: "font-size: 90px;" }] }] }]
        }
    }
    show.layouts[layoutId].slides = [{ id: slideId }]

    setTempShows([{ id, show }], { asIs: true, suppressFinishedToast: true })
    newToast("Slide added to the service")
}
