import { get, writable } from "svelte/store"
import { getFirstActiveOutput } from "../components/helpers/output"
import { _show } from "../components/helpers/shows"
import { blackoutActive, failSafeActive } from "../components/output/failSafe"
import { outputs, showsCache, special } from "../stores"
import { DEFAULT_LIVE_SHARE_BASE_URL, createLiveShareClient, type LiveSlideInput } from "./liveShare"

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

let client = createLiveShareClient({ baseUrl: DEFAULT_LIVE_SHARE_BASE_URL })
let currentBaseUrl = DEFAULT_LIVE_SHARE_BASE_URL
let lastSnapshotKey = ""
let initialized = false

function getClient() {
    const configured = String(get(special)?.liveShareBaseUrl || DEFAULT_LIVE_SHARE_BASE_URL).trim() || DEFAULT_LIVE_SHARE_BASE_URL
    if (configured !== currentBaseUrl && !client.isActive()) {
        currentBaseUrl = configured
        client = createLiveShareClient({ baseUrl: configured })
    }
    return client
}

function readLiveInput(): LiveSlideInput {
    const blank = Boolean(get(blackoutActive) || get(failSafeActive))
    const outSlide = getFirstActiveOutput(get(outputs))?.out?.slide
    if (blank || !outSlide?.id) {
        return { show: null, layoutRef: [], index: -1, blank: true }
    }
    const showRef = _show(outSlide.id)
    const show = showRef.get()
    const layoutRef = showRef.layouts([outSlide.layout]).ref()[0] || []
    const index = outSlide.index ?? -1
    if (!show || index < 0 || index >= layoutRef.length) {
        return { show: null, layoutRef: [], index: -1, blank: true }
    }
    return { show, layoutRef, index, blank: false }
}

function snapshotKey(input: LiveSlideInput): string {
    if (input.blank || !input.show) return "BLANK"
    const slideId = input.layoutRef[input.index]?.id || ""
    return `${input.show.name}|${input.show.meta?.key || ""}|${input.index}|${slideId}|${input.layoutRef.length}`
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

export async function startLiveShare(): Promise<boolean> {
    const c = getClient()
    const deviceKey = String(get(special)?.liveShareDeviceKey || "")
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
        showsCache.subscribe(() => pushCurrentLiveState())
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
