import fs from "fs"
import { describe, expect, it } from "vitest"
import { menuTarget, rememberMenuTarget } from "./buttonMenu"

const read = (file: string) => fs.readFileSync(`src/frontend/${file}`, "utf8")
const top = read("components/main/Top.svelte")
const modal = read("components/edit/EwEditorModal.svelte")
const editor = read("components/edit/Editor.svelte")
const menus = read("components/context/contextMenus.ts")
const clicks = read("components/context/menuClick.ts")

// `on:click={x => y}` holds a ">", so a tag ends at the first ">" that starts a new line
const buttonTags = (source: string) => source.split("<button").slice(1).map((part) => part.slice(0, part.indexOf(">\n")))

describe("visible buttons", () => {
    it("every toolbar and editor window button does something", () => {
        for (const source of [top, modal]) {
            const tags = buttonTags(source)
            expect(tags.length).toBeGreaterThan(3)
            tags.forEach((tag) => expect(tag).toContain("on:click"))
        }
        const forwarded = [...modal.matchAll(/dispatch\("(\w+)"/g)].map((m) => m[1])
        forwarded.forEach((event) => expect(editor, event).toContain(`on:${event}=`))
    })

    it("every editor tool is handled", () => {
        const ids = [...modal.slice(modal.indexOf("const tools = ["), modal.indexOf("</script>")).matchAll(/id: "(\w+)"/g)].map((m) => m[1])
        expect(ids.length).toBeGreaterThan(0)
        ids.forEach((id) => expect(editor, id).toContain(`e.detail === "${id}"`))
    })

    it("every item of the More menu has a label and an action", () => {
        const ids = [...menus.match(/more_app: \[(.*)\]/)![1].matchAll(/"(\w+)"/g)].map((m) => m[1]).filter((id) => id !== "SEPARATOR")
        ids.forEach((id) => {
            expect(menus, id).toMatch(new RegExp(`^    ${id}: \\{`, "m"))
            expect(clicks, id).toMatch(new RegExp(`^    ${id}: `, "m"))
            expect(clicks, id).not.toMatch(new RegExp(`^    ${id}: \\(\\) => \\{\\},`, "m"))
        })
    })
})

describe("Options button target", () => {
    const press = (ownerClass: string[], inToolbar = false) => {
        const owner = { classList: ownerClass, closest: () => (inToolbar ? {} : null) }
        const target = { isConnected: true, closest: () => owner }
        rememberMenuTarget({ target } as any)
        return target
    }

    it("keeps the exact element pressed and ignores the toolbar and plain areas", () => {
        const slide = press(["slide", "context", "#slide"])
        press(["context"])
        press(["context", "#more_app"], true)
        expect(menuTarget()).toBe(slide)
    })
})
