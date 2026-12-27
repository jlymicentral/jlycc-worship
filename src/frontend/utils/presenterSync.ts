// App-level Presenter / Musician live slide sync:
// - Runs regardless of whether Settings > Share is open (fixes 110-H3)
// - Interleaves line.chords inline as [Chord] and includes songKey (fixes 110-H2)

import { Main } from "../../types/IPC/Main"
import { sendMain } from "../IPC/main"
import { outputs } from "../stores"
import { getFirstActiveOutput } from "../components/helpers/output"
import { _show } from "../components/helpers/shows"
import { extractSongKey, formatSlideWithChords } from "./bandNashville"

let started = false
export function startPresenterLiveSync() {
    if (started) return
    started = true
    outputs.subscribe(() => {
        const out = getFirstActiveOutput()
        const outSlide = out?.out?.slide
        if (!outSlide?.id) {
            sendMain(Main.PRESENTER_UPDATE_LIVE, {
                title: "",
                currentSlide: "",
                nextSlide: "",
                itemText: "",
                songKey: "",
                slideIndex: -1,
                totalSlides: 0
            })
            return
        }
        const showRef = _show(outSlide.id)
        const show = showRef.get()
        const slides = show?.slides || {}
        const layoutRef = showRef.layouts([outSlide.layout]).ref()[0] || []
        const idx = outSlide.index ?? -1
        const currentSlideObj = slides[layoutRef[idx]?.id]
        const nextSlideObj = slides[layoutRef[idx + 1]?.id]
        const currentSlide = formatSlideWithChords(currentSlideObj)
        const nextSlide = formatSlideWithChords(nextSlideObj)
        const itemText = layoutRef
            .map((r: any) => formatSlideWithChords(slides[r.id]))
            .filter(Boolean)
            .join("\n\n")

        sendMain(Main.PRESENTER_UPDATE_LIVE, {
            title: show?.name || "",
            currentSlide,
            nextSlide,
            itemText,
            songKey: extractSongKey(show),
            slideIndex: idx,
            totalSlides: layoutRef.length
        })
    })
}
