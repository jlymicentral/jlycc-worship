import { app, Menu, type WebContents, type ContextMenuParams } from "electron"

// Cut/Copy/Paste/Select All on right-click for every text field, in every window.
// Contenteditable slide text keeps its own menu ("none" form control type).
export function editMenuItems(contents: WebContents, params: ContextMenuParams) {
    if (!params.isEditable || params.formControlType === "none") return []

    const spelling = params.misspelledWord ? params.dictionarySuggestions.map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) })) : []
    return [
        ...spelling,
        ...(spelling.length ? [{ type: "separator" as const }] : []),
        { label: "Cut", enabled: params.editFlags.canCut, click: () => contents.cut() },
        { label: "Copy", enabled: params.editFlags.canCopy, click: () => contents.copy() },
        { label: "Paste", enabled: params.editFlags.canPaste, click: () => contents.paste() },
        { type: "separator" as const },
        { label: "Select All", click: () => contents.selectAll() }
    ]
}

export function registerEditContextMenu() {
    app.on("web-contents-created", (_e, contents) => {
        contents.on("context-menu", (_event, params) => {
            const items = editMenuItems(contents, params)
            if (items.length) Menu.buildFromTemplate(items).popup()
        })
    })
}
