import { writable } from "svelte/store"
import { describe, expect, it, vi } from "vitest"

const saved = vi.hoisted(() => [] as any[])
vi.mock("../stores", () => Object.fromEntries(["actionTags", "activeDrawerTab", "activePopup", "activeProject", "activeRename", "activeShow", "alertMessage", "categories", "drawerTabsData", "shows"].map((name) => [name, writable(["categories", "shows", "drawerTabsData"].includes(name) ? {} : null)])))
vi.mock("../components/helpers/history", () => ({ history: (a: any) => saved.push(a.newData.data) }))
vi.mock("../components/helpers/setShow", () => ({ convertOldShowValues: (a: any) => a }))
vi.mock("../components/helpers/show", () => ({ checkName: (name: string) => name }))
vi.mock("../utils/common", () => ({ newToast: () => {} }))
vi.mock("./txt", () => ({ convertText: () => {} }))

import { importShow } from "./importHelpers"

describe("own .show import", () => {
    it("comes in exactly as exported", async () => {
        const slides = { v: { group: "verse", globalGroup: "verse", color: null, settings: {}, notes: "", items: [{ type: "text", style: "", lines: ["1", "2", "3"].map((value) => ({ align: "", text: [{ value, style: "" }] })) }] } }
        const show = { name: "s", category: null, settings: { activeLayout: "a", template: null }, slides, layouts: { a: { name: "", notes: "", slides: [{ id: "v" }] } } }
        await importShow([{ content: JSON.stringify(["id", show]), name: "s" }])
        await vi.waitFor(() => expect(saved).toHaveLength(1))
        expect(saved[0].slides).toEqual(slides)
    })
})
