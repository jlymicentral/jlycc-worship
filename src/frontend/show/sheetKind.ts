export const SHEET_EXTENSIONS = ["abc", "musicxml", "xml", "pdf", "png", "jpg", "jpeg"]

export function sheetKind(path: string): "abc" | "musicxml" | "pdf" | "image" {
    const extension = (path.split(".").pop() || "").toLowerCase()
    if (extension === "abc") return "abc"
    if (extension === "musicxml" || extension === "xml") return "musicxml"
    return extension === "pdf" ? "pdf" : "image"
}
