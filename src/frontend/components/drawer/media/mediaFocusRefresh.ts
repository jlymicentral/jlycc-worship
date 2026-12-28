import type { FileFolder } from "../../../../types/Main"
import type { Outputs } from "../../../../types/Output"

export function isOutputLive(outputDisplay: boolean, outputs: Outputs | null | undefined): boolean {
    if (outputDisplay) return true
    if (!outputs) return false

    return Object.values(outputs).some((output) => {
        if (!output || !output.enabled || output.stageOutput || !output.out) return false
        const { slide, background, overlays, effects } = output.out
        return Boolean(slide || background || overlays?.length || effects?.length)
    })
}

export function getFocusRefreshDepth(searchValue: string): number {
    return searchValue.length >= 2 ? 5 : 0
}

function fileSignature(item: FileFolder): string {
    if (item.isFolder) {
        const files = [...(item.files || [])].sort().join("\0")
        return `D:${item.path}\0${item.name}\0${files}`
    }
    return `F:${item.path}\0${item.name}\0${item.stats?.mtimeMs ?? ""}\0${item.stats?.size ?? ""}`
}

export function haveMediaFilesChanged(prev: FileFolder[], next: FileFolder[]): boolean {
    if (prev.length !== next.length) return true

    const prevMap = new Map(prev.map((item) => [item.path, fileSignature(item)]))
    if (prevMap.size !== next.length) return true

    for (const item of next) {
        if (prevMap.get(item.path) !== fileSignature(item)) return true
    }

    return false
}
