import { get, writable } from "svelte/store"
import { Main } from "../../types/IPC/Main"
import { SAVED_LIVE_KEY } from "../../types/SavedKeys"
import { requestMain } from "../IPC/main"
import { getFirstActiveOutput } from "../components/helpers/output"
import { _show } from "../components/helpers/shows"
import { blackoutActive, failSafeActive, logoActive } from "../components/output/failSafe"
import { activeProject, activeShow, outputs, projects, showsCache, special } from "../stores"
import { DEFAULT_LIVE_SHARE_BASE_URL, createLiveShareClient, type LiveSlideInput } from "./liveShare"
import { activeProgramme, getSavedTeamApiKey, readActiveLiveProgramme } from "./programmeStore"
import { getShowTransposedForProject } from "./singerKeyStore"
import { teamApiFetch } from "./teamApi"

export interface LiveShareStatus {
    active: boolean
    busy: boolean
    url: string
    code: string
    expiresAt: string
    error: string
}

const initialStatus: LiveShareStatus = {
    active: false,
    busy: false,
    url: "",
    code: "",
    expiresAt: "",
    error: ""
}

export const liveShareStatus = writable<LiveShareStatus>(initialStatus)

let client = createLiveShareClient({ baseUrl: DEFAULT_LIVE_SHARE_BASE_URL, fetchFn: teamApiFetch })
let currentBaseUrl = DEFAULT_LIVE_SHARE_BASE_URL
let lastSnapshotKey = ""
let initialized = false

function getClient() {
    const configured = String(get(special)?.liveShareBaseUrl || get(special)?.teamProgrammeBaseUrl || DEFAULT_LIVE_SHARE_BASE_URL).trim() || DEFAULT_LIVE_SHARE_BASE_URL
    if (configured !== currentBaseUrl && !client.isActive()) {
        currentBaseUrl = configured
        client = createLiveShareClient({ baseUrl: configured, fetchFn: teamApiFetch })
    }
    return client
}

function readLiveInput(): LiveSlideInput {
    const blank = Boolean(get(blackoutActive) || get(failSafeActive) || get(logoActive))
    const outSlide = getFirstActiveOutput(get(outputs))?.out?.slide
    const programme = readActiveLiveProgramme(outSlide?.id || null)

    if (blank || !outSlide?.id) {
        return { show: null, layoutRef: [], index: 0, blank: true, programme }
    }
    const showRef = _show(outSlide.id)
    const show = showRef.get()
    const layoutRef = showRef.layouts([outSlide.layout]).ref()[0] || []
    const index = outSlide.index ?? -1
    if (!show || index < 0 || index >= layoutRef.length) {
        return { show: null, layoutRef: [], index: 0, blank: true, programme }
    }

    // Apply singer-key transposition (never mutates stored show) and forward sounding key.
    const activeIdx = get(activeShow)?.id === outSlide.id ? get(activeShow)?.index : undefined
    const transposed = getShowTransposedForProject(show, outSlide.id, activeIdx)
    const transposedShow = transposed.semitones !== 0 ? { ...show, slides: transposed.slides } : show
    const key = transposed.key || show.meta?.key || ""

    return { show: transposedShow, layoutRef, index, blank: false, key, programme }
}

function snapshotKey(input: LiveSlideInput): string {
    const progKey = input.programme ? `${input.programme.current}/${input.programme.items.length}` : ""
    if (input.blank || !input.show) return `BLANK|${progKey}`
    const slideId = input.layoutRef[input.index]?.id || ""
    return `${input.show.name}|${input.key || ""}|${input.index}|${slideId}|${input.layoutRef.length}|${progKey}`
}

export function pushCurrentLiveState(force = false): void {
    const c = getClient()
    if (!c.isActive()) return
    const input = readLiveInput()
    const key = snapshotKey(input)
    if (!force && key === lastSnapshotKey) return
    lastSnapshotKey = key
    void c.push(input).then(() => {
        const err = c.getLastError()
        liveShareStatus.update((s) => ({
            ...s,
            active: c.isActive(),
            error: err
        }))
    })
}

/** Older versions kept the device key in the settings file, readable by the UI. */
export async function moveLiveKeyToMain() {
    const old = String(get(special)?.liveShareDeviceKey || "").trim()
    if (!old) return
    const res = await requestMain(Main.LIVE_SHARE_SET_KEY, { key: old }).catch(() => null)
    if (res?.ok) special.update((a) => ({ ...a, liveShareDeviceKey: undefined }))
}

export async function startLiveShare(): Promise<boolean> {
    const c = getClient()
    await moveLiveKeyToMain()
    const own = await requestMain(Main.LIVE_SHARE_KEY_STATUS).catch(() => null)
    const deviceKey = own?.hasKey ? SAVED_LIVE_KEY : await getSavedTeamApiKey()
    liveShareStatus.update((s) => ({ ...s, busy: true, error: "" }))
    const session = await c.start(deviceKey)
    if (!session) {
        liveShareStatus.set({ ...initialStatus, error: c.getLastError() })
        return false
    }
    lastSnapshotKey = ""
    liveShareStatus.set({
        active: true,
        busy: false,
        url: session.url,
        code: session.code,
        expiresAt: session.expiresAt,
        error: ""
    })
    pushCurrentLiveState(true)
    return true
}

export async function stopLiveShare(opts: { keepalive?: boolean } = {}): Promise<void> {
    const c = getClient()
    lastSnapshotKey = ""
    liveShareStatus.set(initialStatus)
    await c.stop(opts)
}

export function initLiveShareLifecycle(): () => void {
    if (initialized) return () => {}
    initialized = true

    const unsubs = [
        outputs.subscribe(() => pushCurrentLiveState()),
        blackoutActive.subscribe(() => pushCurrentLiveState()),
        failSafeActive.subscribe(() => pushCurrentLiveState()),
        logoActive.subscribe(() => pushCurrentLiveState()),
        showsCache.subscribe(() => pushCurrentLiveState()),
        projects.subscribe(() => pushCurrentLiveState()),
        activeProject.subscribe(() => pushCurrentLiveState()),
        activeShow.subscribe(() => pushCurrentLiveState()),
        special.subscribe(() => pushCurrentLiveState()),
        activeProgramme.subscribe(() => pushCurrentLiveState())
    ]

    const onBeforeUnload = () => {
        if (getClient().isActive()) {
            void stopLiveShare({ keepalive: true })
        }
    }
    window.addEventListener("beforeunload", onBeforeUnload)

    return () => {
        initialized = false
        unsubs.forEach((fn) => fn())
        window.removeEventListener("beforeunload", onBeforeUnload)
    }
}
