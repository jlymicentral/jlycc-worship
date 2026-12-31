import { applySongFont, openSongStyle } from "../../components/songs/lineUp"
// Reads what this computer has, and runs one confirmed assistant step with the app's existing actions.
import { get } from "svelte/store"
import { uid } from "uid"
import { OUTPUT } from "../../../types/Channels"
import { Main } from "../../../types/IPC/Main"
import { API_ACTIONS } from "../../components/actions/api"
import { createProject } from "../../components/actions/apiHelper"
import { addSongToService, getBibles, setBible } from "../../components/actions/setupApi"
import { autopilotMode, setAutopilotMode } from "../../components/drawer/bible/autopilot"
import { createNewTimer, resetTimer } from "../../components/drawer/timers/timers"
import { exportProject } from "../../components/export/project"
import { history } from "../../components/helpers/history"
import { toggleOutputs } from "../../components/helpers/output"
import { loadShows } from "../../components/helpers/setShow"
import { checkName } from "../../components/helpers/show"
import { startShow } from "../../components/helpers/showActions"
import { pickPrimaryOutputId } from "../../components/main/popups/setupWizard"
import { clearBackground, clearOverlays, clearSlide, clearTimers, restoreOutput } from "../../components/output/clear"
import { toggleLogo } from "../../components/output/failSafe"
import { formatText } from "../../components/show/formatTextEditor"
import { getPlainEditorText } from "../../components/show/getTextEditor"
import { applySongTheme } from "../../components/songs/songTheme"
import { setTempShows } from "../../converters/importHelpers"
import { requestMain } from "../../IPC/main"
import { activeDrawerTab, activePage, activePopup, activeProject, activeShow, ai, aiSttStatus, categories, disabledServers, drawerTabsData, language, outLocked, outputs, overlays, popupData, projects, settingsTab, shows, special, stageShows, templates, theme, themes, timers } from "../../stores"
import { transposeText } from "../../utils/chordTranspose"
import { send } from "../../utils/request"
import { save } from "../../utils/save"
import { buildShowFromStructuredLyrics } from "../../utils/ytSongLyrics"
import { SpeechToText } from "../stt/stt"
import type { AssistantContext, AssistantStep } from "./assistantPlan"

export type Undo = () => void

export async function assistantContext(): Promise<AssistantContext> {
    const devices = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) || []
    const displays: any[] = (await requestMain(Main.GET_DISPLAYS).catch(() => [])) || []
    const named = (record: { [key: string]: any }) =>
        Object.entries(record || {}).map(([id, a]) => ({
            id,
            name: String(a?.name || id)
        }))

    return {
        bibles: getBibles().map((b) => ({ id: b.id, name: b.name })),
        mics: devices
            .filter((d) => d.kind === "audioinput" && d.deviceId !== "default")
            .map((d, i) => ({
                id: d.deviceId,
                name: d.label || `Microphone ${i + 1}`
            })),
        displays: displays.map((d) => ({
            id: String(d.id),
            name: `${d.bounds.width}x${d.bounds.height}${d.internal ? ", built-in" : ""}`
        })),
        themes: named(get(templates)),
        services: named(get(projects)).filter((p) => !get(projects)[p.id]?.deleted),
        songs: named(get(shows)),
        listenMode: get(autopilotMode),
        stageLayouts: named(get(stageShows)).filter((s) => !get(stageShows)[s.id]?.disabled),
        overlays: named(get(overlays)),
        timers: named(get(timers)),
        uiThemes: named(get(themes))
    }
}

function setStt(key: string, value: unknown) {
    ai.update((a: any) => ({ ...a, stt: { ...(a.stt || {}), [key]: value } }))
    if (key === "inputGainDb") SpeechToText.setInputGainDb(Number(value || 0))
    else if (get(aiSttStatus).state === "listening") void SpeechToText.restartCapture()
}

async function moveOutput(outputId: string, bounds: any, screen: string | null) {
    outputs.update((a) => {
        if (!a[outputId]) return a
        a[outputId] = { ...a[outputId], bounds, screen }
        return a
    })
    await new Promise((resolve) => setTimeout(resolve, 100))
    send(OUTPUT, ["UPDATE_BOUNDS"], { id: outputId, ...get(outputs)[outputId] })
}

/** Returns how to undo it, or null when only the app's own undo (Ctrl+Z) covers it. Throws with a plain message. */
export async function applyStep(step: AssistantStep): Promise<Undo | null> {
    if (step.op === "bible") {
        const before = get(drawerTabsData).scripture?.activeSubTab || ""
        setBible({ id: step.id })
        return before ? () => setBible({ id: before }) : null
    }
    if (step.op === "display" || step.op === "output") {
        const outputId = pickPrimaryOutputId(get(outputs))
        const output: any = outputId ? get(outputs)[outputId] : null
        if (!outputId || !output) throw new Error("No audience output is set up.")
        const wasOn = !!output.enabled
        if (step.op === "output") {
            toggleOutputs([outputId], { state: step.on })
            return () => toggleOutputs([outputId], { state: wasOn })
        }
        const display: any = ((await requestMain(Main.GET_DISPLAYS)) || []).find((d: any) => String(d.id) === step.id)
        if (!display) throw new Error("That screen is no longer connected.")
        const { x, y, width, height } = display.bounds
        const before = { bounds: output.bounds, screen: output.screen }
        await moveOutput(outputId, { x, y, width, height }, step.id)
        toggleOutputs([outputId], { state: true })
        return () => {
            void moveOutput(outputId, before.bounds, before.screen)
            toggleOutputs([outputId], { state: wasOn })
        }
    }
    if (step.op === "mic" || step.op === "gain") {
        const key = step.op === "mic" ? "micDeviceId" : "inputGainDb"
        const before = (get(ai).stt as any)?.[key]
        setStt(key, step.op === "mic" ? step.id : step.db)
        return () => setStt(key, before)
    }
    if (step.op === "listen") {
        const before = get(autopilotMode)
        setAutopilotMode(step.mode)
        return () => setAutopilotMode(before)
    }
    if (step.op === "default_theme") {
        const before = get(special).songTemplate || ""
        const set = (id: string) => special.update((a) => ({ ...a, songTemplate: id }))
        set(step.id)
        return () => set(before)
    }
    if (step.op === "song_theme") {
        if (get(shows)[step.songId]?.locked) throw new Error("That song is locked.")
        await loadShows([step.songId])
        applySongTheme(step.songId, step.themeId)
        return null
    }
    if (step.op === "create_song") {
        const built = buildShowFromStructuredLyrics({
            title: step.title,
            lyrics: step.lyrics,
            category: "song",
            categories: get(categories)
        })
        setTempShows([built])
        applySongTheme(built.id, step.themeId || get(special).songTemplate)
        applySongFont(built.id, get(special).songFont)
        activeShow.set({ id: built.id, type: "show" })
        return null
    }
    if (step.op === "service") {
        const find = () => Object.entries(get(projects)).find(([, p]) => !p.deleted && p.name.toLowerCase() === step.name.toLowerCase())?.[0] || ""
        const existing = find()
        const before = existing ? [...get(projects)[existing].shows] : null
        const previous = get(activeProject)
        if (!existing) createProject({ name: step.name, id: uid() })
        const projectId = find()
        if (!projectId) throw new Error("The service could not be created.")
        for (const song of step.songs) addSongToService({ song, service: step.name })
        activeProject.set(projectId)
        return () => {
            projects.update((a) => {
                if (before) a[projectId] = { ...a[projectId], shows: before, modified: Date.now() }
                else delete a[projectId]
                return a
            })
            activeProject.set(previous)
        }
    }
    if (step.op === "open_page") {
        const before = get(activePage)
        activePage.set(step.page as any)
        return () => activePage.set(before)
    }
    if (step.op === "open_tab") {
        const before = get(activeDrawerTab)
        activeDrawerTab.set(step.tab as any)
        return () => activeDrawerTab.set(before)
    }
    if (step.op === "open_popup") {
        if (step.data) popupData.set(step.data)
        activePopup.set(step.popup as any)
        return () => activePopup.set(null)
    }
    if (step.op === "open_settings") {
        const prevPage = get(activePage)
        const prevTab = get(settingsTab)
        activePage.set("settings")
        settingsTab.set(step.tab as any)
        return () => {
            settingsTab.set(prevTab)
            activePage.set(prevPage)
        }
    }
    if (step.op === "app_action") {
        if (step.action === "save") save()
        return null
    }
    if (step.op === "transpose_song") {
        if (get(shows)[step.songId]?.locked) throw new Error("That song is locked.")
        await loadShows([step.songId])
        const text = getPlainEditorText(step.songId)
        formatText(transposeText(text, step.steps), step.songId)
        return null
    }
    if (step.op === "open_song_style") {
        openSongStyle(step.songId)
        return () => activePopup.set(null)
    }
    if (step.op === "rename_song") {
        if (get(shows)[step.songId]?.locked) throw new Error("That song is locked.")
        await loadShows([step.songId])
        if (!get(shows)[step.songId]) throw new Error("That song could not be loaded.")
        const safeName = checkName(step.title, step.songId)
        history({ id: "SHOWS", newData: { data: [{ id: step.songId, show: { name: safeName } }], replace: true }, location: { page: "drawer" } })
        return null
    }
    if (step.op === "lock_song") {
        await loadShows([step.songId])
        history({ id: "UPDATE", newData: { key: "locked", data: step.on }, oldData: { id: step.songId }, location: { page: "show", id: "show_key" } })
        shows.update((a) => {
            if (a[step.songId]) a[step.songId] = { ...a[step.songId], locked: step.on }
            return a
        })
        return null
    }
    if (step.op === "delete_song") {
        if (get(shows)[step.songId]?.locked) throw new Error("That song is locked.")
        // Undoable via Ctrl+Z through the app's own SHOWS history handler
        history({ id: "SHOWS", oldData: { data: [{ id: step.songId }] }, location: { page: "drawer" } })
        return null
    }
    if (step.op === "open_service") {
        const before = get(activeProject)
        activeProject.set(step.projectId)
        return () => activeProject.set(before)
    }
    if (step.op === "remove_from_service") {
        const proj = get(projects)[step.projectId]
        if (!proj) throw new Error("Service was not found.")
        const before = [...proj.shows]
        projects.update((a) => {
            if (a[step.projectId]) a[step.projectId] = { ...a[step.projectId], shows: a[step.projectId].shows.filter((s) => s.id !== step.songId), modified: Date.now() }
            return a
        })
        return () =>
            projects.update((a) => {
                if (a[step.projectId]) a[step.projectId] = { ...a[step.projectId], shows: before, modified: Date.now() }
                return a
            })
    }
    if (step.op === "delete_service") {
        if (!get(projects)[step.projectId]) throw new Error("Service was not found.")
        API_ACTIONS.delete_project?.({ id: step.projectId })
        return null
    }
    if (step.op === "export_service") {
        const proj = get(projects)[step.projectId]
        if (!proj) throw new Error("Service was not found.")
        exportProject(proj, step.projectId)
        return null
    }
    if (step.op === "live_clear") {
        if (get(outLocked)) throw new Error("Output is locked.")
        if (step.kind === "slide") clearSlide()
        else if (step.kind === "background") clearBackground()
        else if (step.kind === "overlays") clearOverlays()
        else if (step.kind === "audio") API_ACTIONS.clear_audio?.()
        else if (step.kind === "timers") clearTimers()
        else if (step.kind === "restore") restoreOutput()
        else if (step.kind === "logo") toggleLogo()
        return null
    }
    if (step.op === "lock_output") {
        if (step.on) outLocked.set(true)
        return null
    }
    if (step.op === "go_live_song") {
        if (get(outLocked)) throw new Error("Output is locked.")
        startShow(step.songId)
        return null
    }
    if (step.op === "go_live_verse") {
        if (get(outLocked)) throw new Error("Output is locked.")
        const res = await API_ACTIONS.start_scripture?.({ id: "", reference: step.reference })
        if (res === false) throw new Error(`Could not find ${step.reference} in the active Bible.`)
        return null
    }
    if (step.op === "stage_layout") {
        API_ACTIONS.change_stage_output_layout?.({ stageLayoutId: step.layoutId })
        return null
    }
    if (step.op === "stage_message") {
        API_ACTIONS.set_stage_message?.({ text: step.text })
        return null
    }
    if (step.op === "toggle_server") {
        const before = { ...get(disabledServers) }
        disabledServers.update((a) => ({ ...a, [step.server]: !step.on }))
        return () => disabledServers.set(before)
    }
    if (step.op === "toggle_overlay") {
        if (get(outLocked)) throw new Error("Output is locked.")
        API_ACTIONS.id_select_overlay?.({ id: step.overlayId })
        return null
    }
    if (step.op === "create_timer") {
        const timerId = createNewTimer(step.name)
        timers.update((a) => {
            if (a[timerId]) a[timerId] = { ...a[timerId], start: step.seconds, end: 0 }
            return a
        })
        return null
    }
    if (step.op === "timer_action") {
        if (step.action === "start") API_ACTIONS.id_start_timer?.({ id: step.timerId })
        else if (step.action === "pause") API_ACTIONS.id_pause_timer?.({ id: step.timerId })
        else if (step.action === "stop") API_ACTIONS.id_stop_timer?.({ id: step.timerId })
        else if (step.action === "reset") resetTimer(step.timerId)
        return null
    }
    if (step.op === "recording") {
        if (step.on) API_ACTIONS.start_output_recording?.({})
        else API_ACTIONS.stop_output_recording?.({})
        return null
    }
    if (step.op === "streaming") {
        if (step.on) API_ACTIONS.start_rtmp_stream?.({})
        else API_ACTIONS.stop_rtmp_stream?.({})
        return null
    }
    if (step.op === "ui_theme") {
        const before = get(theme)
        theme.set(step.themeId)
        return () => theme.set(before)
    }
    if (step.op === "language") {
        const before = get(language)
        language.set(step.code)
        return () => language.set(before)
    }
    // live commands run through the chat box, which checks the output lock
    return null
}
