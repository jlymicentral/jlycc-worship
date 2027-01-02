import { app } from "electron"
import fs from "fs/promises"
import path from "path"
import { ToMain } from "../../types/IPC/ToMain"
import { sendToMain } from "../IPC/main"
import { downloadFfmpeg, resolveFfmpegPath } from "../streaming/ffmpegManager"
import { getDataFolderPath } from "../utils/files"
import { ensureYtDlp, runYtDlp, videoUrl, ytDlpArgs, type OnlineVideo } from "./onlineVideoDownload"

const running = new Map<string, Promise<{ path?: string; error?: string }>>()

export function saveOnlineVideo(video: OnlineVideo) {
    const key = `${video.type}-${video.id}`
    let job = running.get(key)
    if (!job) {
        job = save(video, key).finally(() => running.delete(key))
        running.set(key, job)
    }
    return job
}

async function save(video: OnlineVideo, key: string) {
    const url = videoUrl(video)
    if (!url) return { error: "This video link cannot be saved." }

    const report = (progress: number, status: "downloading" | "complete" | "error" = "downloading") => sendToMain(ToMain.MEDIA_DOWNLOAD_PROGRESS, { url: key, name: "Saving video", progress, total: 100, status })
    try {
        const out = path.join(getDataFolderPath("onlineMedia"), "videos", `${key}.mp4`)
        const exists = await fs.stat(out).catch(() => null)
        if (!exists?.size) {
            report(0)
            const ffmpeg = (await resolveFfmpegPath()) || (await downloadFfmpeg(() => {}))
            const bin = await ensureYtDlp(path.join(app.getPath("userData"), "bin"))
            await fs.mkdir(path.dirname(out), { recursive: true })
            await runYtDlp(bin, ytDlpArgs(url, out, ffmpeg, process.execPath), report)
            if (!(await fs.stat(out).catch(() => null))?.size) throw new Error("The video file was not created.")
        }
        report(100, "complete")
        return { path: out }
    } catch (err: any) {
        console.error("Could not save video:", err)
        report(0, "error")
        return { error: String(err?.message || err) }
    }
}
