import { BrowserWindow } from "electron"
import { mkdtemp, rm, writeFile } from "fs/promises"
import { tmpdir } from "os"
import { join } from "path"
import { getDataFolderPath, openInSystem } from "../utils/files"

/** Prints one finished HTML page to a PDF in the exports folder. The page runs no script. */
export async function saveLeadSheetPdf({ name, html, pageSize }: { name: string; html: string; pageSize: "A4" | "Letter" }): Promise<{ path?: string; error?: string }> {
    const safeName =
        name
            .replace(/[^\p{L}\p{N} ._-]+/gu, "")
            .replace(/^[. ]+/, "")
            .slice(0, 80) || "lead sheet"
    const window = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } })
    let tempDir = ""
    try {
        tempDir = await mkdtemp(join(tmpdir(), "my-worship-lead-"))
        const tempHtml = join(tempDir, "sheet.html")
        await writeFile(tempHtml, html, "utf8")
        await window.loadFile(tempHtml)
        const pdf = await window.webContents.printToPDF({ pageSize: pageSize === "Letter" ? "Letter" : "A4", printBackground: true, margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } })
        const folder = getDataFolderPath("exports")
        const path = join(folder, `${safeName} - lead sheet.pdf`)
        await writeFile(path, pdf)
        openInSystem(folder, true)
        return { path }
    } catch (err) {
        return { error: String(err) }
    } finally {
        window.destroy()
        if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => {})
    }
}
