import { get } from "svelte/store"
import { uid } from "uid"
import { DEFAULT_ITEM_STYLE } from "../components/edit/scripts/itemHelpers"
import { getSlidesText } from "../components/edit/scripts/textStyle"
import { setQuickAccessMetadata } from "../components/helpers/setShow"
import { checkName, getGlobalGroup } from "../components/helpers/show"
import { newToast } from "../utils/common"
import { translateText } from "../utils/language"
import { ShowObj } from "./../classes/Show"
import { activePopup, alertMessage, dictionary, groups, shows } from "./../stores"
import { readEwSongs, type EwSong } from "./ewSongs"
import { createCategory, setTempShows } from "./importHelpers"
import { trimNameFromString } from "./txt"

export function convertEasyWorship(data: any) {
    if (!data?.find((a: any) => a.content?.word)) {
        newToast("toast.no_songswords_easyworship")
        return
    }

    const categoryId = createCategory("EasyWorship")
    const { songs, failed } = readEwSongs(data, (line) => !!getGlobalGroup(line))
    const songsCount = songs.length

    let i = 0
    let skipped = 0
    let failedShows = failed
    const importingText = translateText("popup.importing")
    const tempShows: any[] = []

    if (!songsCount) return finish()
    asyncLoop()

    function asyncLoop() {
        const song = songs[i]
        const percentage: string = ((i / songsCount) * 100).toFixed()
        activePopup.set("alert")
        alertMessage.set(importingText + " " + String(i) + "/" + String(songsCount) + " (" + percentage + "%)" + "<br>" + song.title)

        // a bad song must not stop the rest
        try {
            if (get(shows)[song.key]) skipped++ // already imported before
            else {
                const tempShow = buildShow(song)
                if (tempShow) tempShows.push(tempShow)
                else failedShows++
            }
        } catch (err) {
            console.error(err)
            failedShows++
        }

        if (i + 1 < songsCount) {
            i++
            requestAnimationFrame(asyncLoop)
        } else finish()
    }

    function buildShow(song: EwSong) {
        const layoutID = uid()
        let show = new ShowObj(false, categoryId, layoutID)
        show.origin = "easyworship"
        show.meta = { title: song.title, author: song.author, copyright: song.copyright, CCLI: song.ccli }
        if (show.meta.CCLI) show = setQuickAccessMetadata(show, "CCLI", show.meta.CCLI)

        const { slides, layout }: any = createSlides(song.slides)
        show.slides = slides
        show.layouts = { [layoutID]: { name: translateText("example.default"), notes: song.notes, slides: layout } }
        const allText = trimNameFromString(getSlidesText(slides))
        show.name = checkName(song.title || allText || song.key, song.key)
        show.settings.template = "default"

        return allText.length ? { id: song.key, show } : null
    }

    function finish() {
        const summary = `EasyWorship: ${tempShows.length} imported, ${skipped} already there, ${failedShows} could not be read`
        if (tempShows.length) setTempShows(tempShows, { suppressFinishedToast: true })
        else activePopup.set(null)
        newToast(summary)
    }
}

function createSlides(newSlides: string[][]) {
    const slides: any = {}
    const layout: any[] = []

    newSlides?.forEach((slideLines: any) => {
        if (!slideLines.length) slideLines = [""]
        if (slideLines.length) {
            const id: string = uid()
            let group = slideLines[0]
                .replace(/[0-9:]/g, "")
                .toLowerCase()
                .trim()
            if (get(groups)[group]) {
                // console.log("REMOVE FIRST", lines)
                slideLines.shift()
            } else {
                let found = false
                Object.keys(get(groups)).forEach((key) => {
                    const g = get(groups)[key]
                    if (
                        g.default &&
                        get(dictionary)
                            .groups?.[key].replace(/[0-9:]/g, "")
                            .toLowerCase() === group &&
                        !found
                    ) {
                        found = true
                        group = key
                        slideLines.shift()
                    }
                })
            }

            layout.push({ id })
            const items = [
                {
                    style: DEFAULT_ITEM_STYLE,
                    lines: slideLines.map((a: any) => ({ align: "", text: [{ style: "", value: a }] }))
                }
            ]
            slides[id] = {
                group: "",
                color: null,
                settings: {},
                notes: "",
                items
            }

            const globalGroup = getGlobalGroup(group)
            slides[id].globalGroup = globalGroup || "verse"
        }
    })
    // TODO: check for duplicates and create merges

    return { slides, layout }
}
