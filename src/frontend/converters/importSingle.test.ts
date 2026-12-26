import { writable } from "svelte/store"
import { describe, expect, it, vi } from "vitest"

const saved = vi.hoisted(() => [] as any[])
vi.mock("../stores", () => Object.fromEntries(["actionTags", "activeDrawerTab", "activePopup", "activeProject", "activeRename", "activeShow", "alertMessage", "categories", "drawerTabsData", "shows", "activePage", "focusMode", "showsCache", "drawer", "special", "scriptureSettings"].map((name) => [name, writable(["categories", "shows", "drawerTabsData", "special"].includes(name) ? {} : null)])))
vi.mock("../components/helpers/history", () => ({ history: (a: any) => saved.push(a.newData.data) }))
vi.mock("../components/helpers/setShow", () => ({ convertOldShowValues: (a: any) => a, setQuickAccessMetadata: (a: any) => a }))
vi.mock("../components/helpers/show", () => ({ checkName: (name: string) => name, getGlobalGroup: () => "" }))
vi.mock("../utils/common", () => ({ newToast: () => {} }))
vi.mock("../utils/language", () => ({ translateText: (a: string) => a }))
vi.mock("./txt", () => ({ convertText: () => {} }))
vi.mock("../classes/Show", () => ({ ShowObj: class { meta: any = {} } }))
// what xml2json gives for one <Item>: an object, not a list (no DOMParser in node)
vi.mock("./xml", () => ({ xml2json: () => ({ Easyslides: { Item: { Title1: "One", Contents: "line one\nline two" } } }) }))
vi.mock("../components/edit/scripts/itemHelpers", () => ({ DEFAULT_ITEM_STYLE: "" }))

import { convertEasyslides } from "./easyslides"

describe("a song file holding one song", () => {
    it("EasySlides imports it", async () => {
        saved.length = 0
        convertEasyslides([{ content: "<Easyslides/>" }])
        await vi.waitFor(() => expect(saved.map((a) => a.name)).toContain("One"))
    })
})
