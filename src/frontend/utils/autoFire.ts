// "Auto Fire" (Settings, on by default): a clicked lineup song or Bible verse goes live at once.
import type { TrimmedShow } from "../../types/Show"
import type { Categories } from "../../types/Tabs"
import { isSongEntry } from "./songs"

// only an explicit "off" is stored, so new and upgraded profiles start with it on
export const autoFireEnabled = (special: { autoFire?: boolean }) => special.autoFire !== false

interface Setting {
    on: boolean
    locked: boolean // output lock
}
// pointer: a real mouse or touch click, not Enter/Space on a focused button
interface Click {
    ctrl: boolean
    shift: boolean
    alt: boolean
    pointer?: boolean
}

const plain = ({ on, locked }: Setting, click: Click) => on && !locked && !!click.pointer && !click.ctrl && !click.shift && !click.alt

export function autoFireSong(setting: Setting, click: Click, song: { id: string; liveShowId: string; show: TrimmedShow | undefined; categories: Categories; template?: boolean }) {
    // a song already on screen stays where it is, so looking at it again never jumps back to slide 1
    return plain(setting, click) && !song.template && !!song.show && isSongEntry(song.show, song.categories) && song.liveShowId !== song.id
}

export const autoFireVerse = (setting: Setting, click: Click) => plain(setting, click)

/** The song loads first, so check again right before sending: nothing may have changed. pos: its place in the lineup. */
export function stillWanted(id: string, pos: number | null, now: { locked: boolean; template: boolean; selected: { id?: string; index?: number } | null | undefined }) {
    return !now.locked && !now.template && now.selected?.id === id && (pos === null || now.selected.index === pos)
}

/** "Play once loaded" for a verse: tied to one Bible navigation, so a later or failed one never sends it. */
export function createPlayRequest() {
    let pending = 0 // navigation ids start at 1
    return {
        ask(navigation: number, loaded: Promise<boolean>) {
            pending = navigation
            void loaded.then((ok) => {
                if (!ok && pending === navigation) pending = 0
            })
        },
        take(current: number) {
            const play = pending !== 0 && pending === current
            pending = 0
            return play
        }
    }
}
