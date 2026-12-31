import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { Main } from "../../../../types/IPC/Main"

const requestMainMock = vi.fn()

vi.mock("../../../IPC/main", () => ({
    requestMain: (...args: any[]) => requestMainMock(...args),
    sendMain: vi.fn()
}))
vi.mock("../../../utils/common", () => ({ newToast: vi.fn() }))
vi.mock("../../../converters/importHelpers", () => ({ createCategory: vi.fn() }))
vi.mock("../../../classes/Show", () => ({ ShowObj: class {} }))
vi.mock("../../actions/actions", () => ({ customActionActivation: vi.fn() }))
vi.mock("../../edit/scripts/textStyle", () => ({ getItemText: vi.fn(() => "") }))
vi.mock("../../helpers/history", () => ({ history: vi.fn() }))
vi.mock("../../helpers/media", () => ({ getMediaStyle: vi.fn(() => ({})) }))
vi.mock("../../helpers/output", () => ({ getAllNormalOutputs: vi.fn(() => []), getFirstActiveOutput: vi.fn(() => null), setOutput: vi.fn() }))
vi.mock("../../helpers/show", () => ({ checkName: vi.fn((n: string) => n) }))
vi.mock("../../../utils/analytics", () => ({ trackScriptureUsage: vi.fn() }))
vi.mock("../../../utils/templates", () => ({ TemplateHelper: class {} }))
vi.mock("../../../show/slides", () => ({ findBestBreak: vi.fn(), splitTextContentInHalf: vi.fn() }))

describe("ensureBundledBibles + online Bible selection persistence", () => {
    beforeEach(() => {
        requestMainMock.mockReset()
        vi.resetModules()
    })

    it("installs bundled Bibles on fresh install and skips user-removed ones on relaunch", async () => {
        const { deletedDefaults, scriptures } = await import("../../../stores")
        const { ensureBundledBibles, addDownloadedBible } = await import("./scripture")

        requestMainMock.mockImplementation(async (channel: string) => {
            if (channel === Main.BIBLE_BUNDLED) {
                return {
                    bibles: [
                        { id: "kjv", name: "KJV", copyright: "PD" },
                        { id: "adb1905", name: "Ang Dating Biblia 1905", copyright: "PD" }
                    ]
                }
            }
            if (channel === Main.API_BIBLE_KEY_STATUS) return { hasKey: false }
            return null
        })

        scriptures.set({})
        deletedDefaults.set({ scriptures: ["kjv"] })

        await ensureBundledBibles()

        expect(get(scriptures).kjv).toBeUndefined()
        expect(get(scriptures).adb1905?.name).toBe("Ang Dating Biblia 1905")

        // explicit user re-download clears the removed flag
        addDownloadedBible({ id: "kjv", name: "KJV", copyright: "PD" } as any, "KJV")
        expect(get(deletedDefaults).scriptures).not.toContain("kjv")
        expect(get(scriptures).kjv?.name).toBe("KJV")
    })

    it("keeps selected online Bible (NKJV) across sync when online and when offline", async () => {
        const { drawerTabsData, scriptures } = await import("../../../stores")
        const { syncOnlineBibles } = await import("./apiBibleAdapter")

        const nkjvId = "api_bible_nkjv"
        scriptures.set({
            adb1905: { name: "Ang Dating Biblia 1905", id: "adb1905" } as any,
            [nkjvId]: { name: "New King James Version (NKJV)", id: nkjvId, api: true } as any
        })
        drawerTabsData.set({ scripture: { enabled: true, activeSubTab: nkjvId } } as any)

        // Online: key valid, returns NKJV
        requestMainMock.mockImplementation(async (channel: string) => {
            if (channel === Main.API_BIBLE_KEY_STATUS) return { hasKey: true }
            if (channel === Main.API_BIBLE_TEST_KEY) return { ok: true, available: [{ id: nkjvId, copyright: "NKJV copyright" }] }
            return null
        })
        await syncOnlineBibles()
        expect(get(scriptures)[nkjvId]?.api).toBe(true)
        expect(get(drawerTabsData).scripture?.activeSubTab).toBe(nkjvId)

        // Offline: keeps registration and selection
        requestMainMock.mockImplementation(async (channel: string) => {
            if (channel === Main.API_BIBLE_KEY_STATUS) return { hasKey: true }
            if (channel === Main.API_BIBLE_TEST_KEY) return { ok: false, code: "offline" }
            return null
        })
        await syncOnlineBibles()
        expect(get(scriptures)[nkjvId]?.api).toBe(true)
        expect(get(drawerTabsData).scripture?.activeSubTab).toBe(nkjvId)
    })
})
