// The one "Download" for online videos: the card button and the preview popup both call it.
import { get, writable } from "svelte/store"
import { Main } from "../../../../types/IPC/Main"
import type { PlayerVideo } from "../../../../types/Tabs"
import { requestMain } from "../../../IPC/main"
import { playerVideos } from "../../../stores"
import { newToast } from "../../../utils/common"

// old entries can carry "?list=..." or a full link in the id
const videoId = (video: PlayerVideo) => (video.type === "youtube" ? (video.id || "").split("?list")[0].slice(-11) : video.id || "")
export const downloadKey = (video: PlayerVideo) => `${video.type}-${videoId(video)}`
// this session's downloads, by downloadKey; the percent comes from the mediaDownloads store
export type Download = { rid: string; name: string; status: "downloading" | "done" | "error"; error?: string }
export const downloads = writable<{ [key: string]: Download }>({})

// saved paths that are not on this computer (synced from another PC, or deleted)
export const missingFiles = writable<{ [path: string]: boolean }>({})
export const isSaved = (video: PlayerVideo | undefined, missing: { [path: string]: boolean }) => !!video?.localPath && !missing[video.localPath]

export async function checkSavedFiles() {
    const paths = Object.values(get(playerVideos)).flatMap((video) => (video.localPath ? [video.localPath] : []))
    const checked = await Promise.all(paths.map(async (path) => [path, await requestMain(Main.DOES_MEDIA_EXIST, { path, noCache: true })] as const))
    // no answer leaves the file as it was
    missingFiles.update((a) => checked.reduce((all, [path, res]) => (res ? { ...all, [path]: !res.exists } : all), a))
}

/** An online YouTube video may only be a background once it is downloaded. Only explicit full-screen playback is not limited. */
export function blockedBackground(data: { id?: string; path?: string; isStandalone?: boolean } | null | undefined) {
    if (!data || data.isStandalone === true) return false
    const videos = get(playerVideos)
    const video = videos[data.id || ""] || videos[data.path || ""]
    return video?.type === "youtube" && !isSaved(video, get(missingFiles))
}

export async function saveOffline(rid: string) {
    const video = get(playerVideos)[rid]
    if (!video) {
        // Retry on a video that was removed from the library: nothing left to download
        downloads.update((a) => Object.fromEntries(Object.entries(a).filter(([, d]) => d.rid !== rid)))
        return newToast("This video is no longer in the library.")
    }
    const key = downloadKey(video)
    if (get(downloads)[key]?.status === "downloading") return
    const set = (status: Download["status"], error?: string) => downloads.update((a) => ({ ...a, [key]: { rid, name: video.name || "Video", status, error } }))
    set("downloading")
    newToast("Downloading this video. Download only videos you are allowed to use.")

    const res = await requestMain(Main.ONLINE_VIDEO_SAVE, { type: video.type as "youtube" | "vimeo", id: videoId(video) }, undefined, 60 * 60 * 1000)
    if (!res?.path) {
        const error = res?.error || "No answer from the app."
        set("error", error)
        return newToast(`Could not download "${video.name}". ${error}`)
    }

    playerVideos.update((a) => (a[rid] ? { ...a, [rid]: { ...a[rid], localPath: res.path } } : a))
    missingFiles.update((a) => ({ ...a, [res.path!]: false }))
    set("done")
    newToast(`"${video.name}" is saved on this computer.`)
}
