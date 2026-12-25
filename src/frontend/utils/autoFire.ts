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

export function autoFireSong(setting: Setting, click: Click, song: { id: string; liveShowId: string; show: TrimmedShow | undefined; categories: Categories }) {
    // a song already on screen stays where it is, so looking at it again never jumps back to slide 1
    return plain(setting, click) && !!song.show && isSongEntry(song.show, song.categories) && song.liveShowId !== song.id
}

export const autoFireVerse = (setting: Setting, click: Click) => plain(setting, click)
