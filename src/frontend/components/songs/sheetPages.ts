import { getDocument, GlobalWorkerOptions } from "pdfjs-dist"
import { Main } from "../../../types/IPC/Main"
import { requestMain } from "../../IPC/main"
import { sheetKind } from "../../show/sheetKind"
import { encodeFilePath, getBase64Path } from "../helpers/media"

export async function pdfPages(path: string): Promise<HTMLCanvasElement[]> {
    GlobalWorkerOptions.workerSrc = "./assets/pdf.worker.min.mjs"
    const pdf = await getDocument({ url: encodeFilePath(path) }).promise
    const pages: HTMLCanvasElement[] = []
    for (let number = 1; number <= Math.min(pdf.numPages, 8); number++) {
        const page = await pdf.getPage(number)
        const viewport = page.getViewport({ scale: 1.5 })
        const canvas = document.createElement("canvas")
        canvas.width = viewport.width
        canvas.height = viewport.height
        await page.render({ canvas, viewport }).promise
        pages.push(canvas)
    }
    return pages
}

const MAX_CACHED_SHEETS = 20
const sheetImageCache = new Map<string, Promise<string[]>>()

export function clearSheetImagesCache() {
    sheetImageCache.clear()
}

async function sheetCacheKey(path: string): Promise<string> {
    try {
        const info = await requestMain(Main.FILE_INFO, path)
        const mtime = info?.stat?.mtimeMs ?? (info?.stat?.mtime ? new Date(info.stat.mtime).getTime() : 0)
        return mtime ? `${path}:${mtime}` : path
    } catch {
        return path
    }
}

/** Pictures of an attached sheet, to send to another device. Cached by path+mtime; empty results and notation files are not cached. */
export async function sheetImages(path: string): Promise<string[]> {
    const kind = sheetKind(path)
    if (kind !== "pdf" && kind !== "image") return []

    const key = await sheetCacheKey(path)
    const cached = sheetImageCache.get(key)
    if (cached) return cached

    const pending = (async () => {
        if (kind === "pdf") return (await pdfPages(path)).map((a) => a.toDataURL("image/jpeg", 0.85))
        const data = await getBase64Path(path, 1600)
        return data ? [data] : []
    })()
        .then((images) => {
            if (!images.length) sheetImageCache.delete(key)
            return images
        })
        .catch((err) => {
            sheetImageCache.delete(key)
            throw err
        })

    if (sheetImageCache.size >= MAX_CACHED_SHEETS) {
        const oldest = sheetImageCache.keys().next().value
        if (oldest) sheetImageCache.delete(oldest)
    }
    sheetImageCache.set(key, pending)
    return pending
}
