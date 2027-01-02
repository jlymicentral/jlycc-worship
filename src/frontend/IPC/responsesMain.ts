import { useSelection } from "../components/songs/songsView"
import { renameOldBandDefault } from "../show/dsMonitor"
import { get } from "svelte/store"
import { openPendingPacks } from "../components/songs/songPack"
import { uid } from "uid"
import type { ContentProviderId } from "../../electron/contentProviders/base/types"
import type { ToMainSendPayloads } from "../../types/IPC/ToMain"
import { LAN_CONTROL_FEATURE_ENABLED } from "../../types/featureFlags"
import { ToMain } from "../../types/IPC/ToMain"
import type { Project } from "../../types/Projects"
import type { Show, Slide } from "../../types/Show"
import { Transcript } from "../ai/stt/transcript"
import { bibleFastEnter } from "../components/drawer/bible/bibleFast"
import { OutputHelper } from "../components/helpers/OutputHelper"
import { startShow } from "../components/helpers/showActions"
import { clearAll } from "../components/output/clear"
import { toggleBlackout } from "../components/output/failSafe"
import { API_ACTIONS, triggerAction } from "../components/actions/api"
import { receivedMidi } from "../components/actions/midi"
import { receivedHid } from "../components/actions/hid"
import { menuClick } from "../components/context/menuClick"
import { generateScriptureShowFromReference } from "../components/drawer/bible/scripture"
import { getCurrentTimerValue } from "../components/drawer/timers/timers"
import { _getVariableValue, getDynamicValue } from "../components/edit/scripts/itemHelpers"
import { clone, keysToID } from "../components/helpers/array"
import { addDrawerFolder } from "../components/helpers/dropActions"
import { history } from "../components/helpers/history"
import { captureCanvas, getExtension, getFileName, removeExtension, setMediaTracks } from "../components/helpers/media"
import { getActiveOutputs } from "../components/helpers/output"
import { loadShows, saveTextCache } from "../components/helpers/setShow"
import { checkName, getGlobalGroup, getLabelId } from "../components/helpers/show"
import { joinTimeBig } from "../components/helpers/time"
import { defaultThemes } from "../components/settings/tabs/defaultThemes"
import { processTimecodeFrame, updateTimelineStatus, updateTimelineTime } from "../components/timeline/timecode"
import { importBibles } from "../converters/bible"
import { convertCalendar } from "../converters/calendar"
import { convertChordPro } from "../converters/chordpro"
import { convertCSV } from "../converters/csv"
import { convertEasyslides } from "../converters/easyslides"
import { convertEasyWorship } from "../converters/easyworship"
import { createImageShow } from "../converters/imageShow"
import { createCategory, importAction, collectShows, importOverlay, importShow, importSpecific, importStage, importTemplate, setTempShows } from "../converters/importHelpers"
import { reviewSongs } from "../converters/importReview"
import { convertMediaShout } from "../converters/mediashout"
import { convertOpenLP } from "../converters/openlp"
import { convertOpenSong } from "../converters/opensong"
import { convertPowerpoint } from "../converters/powerpoint/powerpointImporter"
import { addToProject, importProject, updateRecentlyAddedFiles } from "../converters/project"
import { convertProPresenter } from "../converters/propresenter"
import { convertQuelea } from "../converters/quelea"
import { convertSoftProjector } from "../converters/softprojector"
import { convertSongbeamerFiles } from "../converters/songbeamer"
import { convertTexts } from "../converters/txt"
import { convertVerseVIEW } from "../converters/verseview"
import { convertVideopsalm } from "../converters/videopsalm"
import {
    activeEdit,
    activePage,
    activePopup,
    activeProject,
    activeShow,
    activeTimers,
    aiSttStatus,
    alertMessage,
    audioData,
    cloudSyncData,
    contentProviderData,
    currentOutputSettings,
    dataPath,
    driveKeys,
    events,
    folders,
    icecastStatus,
    lessonsLoaded,
    loadedState,
    media,
    mediaDownloads,
    outputs,
    overlays,
    pdfImports,
    popupData,
    presentationData,
    projects,
    projectTemplates,
    projectView,
    providerConnections,
    recentFiles,
    redoHistory,
    rtmpStatus,
    streamStats,
    outLocked,
    shows,
    showsCache,
    spellcheck,
    stageShows,
    templates,
    textCache,
    theme,
    themes,
    timers,
    undoHistory,
    usageLog,
    variables,
    windowState
} from "../stores"
import { setupCloudSync } from "../utils/cloudSync"
import { newToast } from "../utils/common"
import { translateText } from "../utils/language"
import { confirmCustom } from "../utils/popup"
import { getProviderItemLink, hashProviderProjectItem, hashProviderShow, mergeProviderProjectItems, setProviderItemLink, syncProviderItemLinks } from "../utils/providerItemLinks"
import { initializeClosing, saveComplete } from "../utils/save"
import { invalidateSearchIndex } from "../utils/searchFast"
import { updateSettings, updateSyncedSettings, updateThemeValues } from "../utils/updateSettings"
import type { MainReturnPayloads } from "./../../types/IPC/Main"
import { Main } from "./../../types/IPC/Main"
import { sendMain } from "./main"

type MainHandler<ID extends Main | ToMain> = (data: ID extends keyof ToMainSendPayloads ? ToMainSendPayloads[ID] : ID extends keyof MainReturnPayloads ? Awaited<MainReturnPayloads[ID]> : undefined) => void
export type MainResponses = {
    [ID in Main | ToMain]?: MainHandler<ID>
}

export const mainResponses: MainResponses = {
    // STORES
    [ToMain.SAVE2]: (a) => saveComplete(a),
    [Main.SETTINGS]: (a) => updateSettings(a),
    [Main.SYNCED_SETTINGS]: (a) => updateSyncedSettings(a),
    [Main.SHOWS]: async (a) => {
        const difference = Object.keys(a).length - Object.keys(get(shows)).length
        if (difference < 15 && Object.keys(get(shows)).length && difference > 0) {
            // get new shows & cache their content
            const newShowIds = Object.keys(a).filter((id) => !get(shows)[id])
            await loadShows(newShowIds)
            newShowIds.forEach((id) => saveTextCache(id, get(showsCache)[id]))
        }

        shows.set(a)
    },
    [Main.STAGE]: (a) => stageShows.set(renameOldBandDefault(a)),
    [Main.PROJECTS]: (a) => {
        const projectsList = a.projects || {}

        // remove "Mark as played" on startup
        Object.values(projectsList).forEach((project) => {
            project?.shows?.forEach((item) => {
                delete item.played
            })
        })

        projects.set(projectsList)
        folders.set(a.folders || {})
        projectTemplates.set(a.projectTemplates || {})
    },
    [Main.OVERLAYS]: (a) => {
        overlays.set(a)
        loadedState.update((s) => [...s, "overlays"])
    },
    [Main.TEMPLATES]: (a) => {
        templates.set(a)
        loadedState.update((s) => [...s, "templates"])
    },
    [Main.EVENTS]: (a) => events.set(a),
    [Main.MEDIA]: (a) => media.set(a),
    [Main.THEMES]: (a) => {
        themes.set(Object.keys(a).length ? a : clone(defaultThemes))

        // update if themes are loaded after settings
        if (get(theme) !== "default") updateThemeValues(get(themes)[get(theme)])
    },
    [Main.DRIVE_API_KEY]: (a) => driveKeys.set(a),
    [Main.HISTORY]: (a) => {
        undoHistory.set(a.undo || [])
        redoHistory.set(a.redo || [])
    },
    [Main.CACHE]: (a) => {
        textCache.set(a.text || {})
        invalidateSearchIndex()
    },
    [Main.USAGE]: (a) => usageLog.set(a),

    // MAIN
    [ToMain.MENU]: (a) => menuClick(a),
    [ToMain.SONG_SELECTION]: (a) => useSelection(a),
    [ToMain.API]: async (a) => await API_ACTIONS[a.action]?.(a.data),
    [Main.DATA_PATH]: (a) => dataPath.set(a),
    [ToMain.SONG_PACK_OPEN]: () => openPendingPacks(),
    [ToMain.ALERT]: (a) => {
        alertMessage.set(a || "")

        if (a === "error.display") {
            const outputIds = getActiveOutputs(get(outputs), false, true)
            currentOutputSettings.set(outputIds[0])
            popupData.set({ activateOutput: true })
            activePopup.set("choose_screen")
            return
        }

        activePopup.set("alert")
    },
    [ToMain.TOAST]: (a) => newToast(a),
    // GPU health degradation notice (electron utils/gpu.ts, ~20s after start): verbose alert with what
    // happened, the implications, and concrete remediation. Composed here so every string is i18n'd.
    [ToMain.GPU_HEALTH]: (a) => {
        if (get(activePopup) === "initialize") return

        // don't inform about this "common" issue
        const compositing = a.issue === "compositing"
        if (compositing) return

        let html = `<h3>${translateText(compositing ? "gpu.no_acceleration" : "gpu.no_video_decode")}</h3><p>${translateText(compositing ? "gpu.no_acceleration_info" : "gpu.no_video_decode_info")}</p>`
        if (a.permissionDenied) {
            html += `<p>User lacks permission to access graphics hardware. Run this, log out and back in:</p><pre style="user-select: text;">sudo usermod -a -G video,render $USER</pre>`
        } else if (a.vaDriverMissing && a.packages?.length) {
            // Linux with no VA-API driver installed at all: name the exact package(s) for the GPU vendor
            html += `<p>${translateText("gpu.va_driver_missing")}</p><pre style="user-select: text;">sudo apt install ${a.packages.join(" ")}</pre>`
        } else {
            html += `<p>${translateText("gpu.update_drivers")}${a.vendorName ? ` (${a.vendorName})` : ""}</p>`
        }

        alertMessage.set(html)
        activePopup.set("alert")
    },
    [ToMain.SPELL_CHECK]: (a) => spellcheck.set(a),
    [Main.CLOSE]: (a) => initializeClosing(a ?? false),
    [ToMain.RECEIVE_MIDI2]: (a) => receivedMidi(a),
    [ToMain.HID_DATA]: (a) => receivedHid(a),
    [Main.DELETE_SHOWS]: (a) => {
        if (!a.deleted.length) {
            newToast("toast.delete_shows_empty")
            return
        }

        alertMessage.set("<h3>Deleted " + a.deleted.length + " files</h3><br>● " + a.deleted.join("<br>● "))
        activePopup.set("alert")
    },
    [ToMain.REFRESH_SHOWS2]: (a) => {
        const oldCount = Object.keys(get(shows)).length
        const newCount = Object.keys(a).length

        shows.set(a)

        if (get(activePopup) || get(activePage) !== "settings") return
        alertMessage.set("<h3>Updated shows</h3><br>● Old shows: " + oldCount + "<br>● New shows: " + newCount)
        activePopup.set("alert")
    },
    [ToMain.BACKUP]: ({ finished, path }) => {
        if (!finished) return activePopup.set(null)

        console.info("Backed up to:", path)
        newToast("settings.backup_finished") // + ": " + path)
    },
    [ToMain.RESTORE2]: ({ finished, starting }) => {
        if (!finished) {
            if (get(activePopup) !== "initialize") activePopup.set(null)
            return
        }
        if (starting) return newToast("settings.restore_started")

        // close opened
        activeEdit.set({ items: [] })
        activeShow.set(null)
        activePage.set("show")
        if (get(activePopup) === "initialize") activePopup.set(null)

        newToast("settings.restore_finished")
    },
    [ToMain.RECENTLY_ADDED_FILES]: (data) => updateRecentlyAddedFiles(data.paths),
    [Main.MEDIA_TRACKS]: (data) => setMediaTracks(data),
    [ToMain.API_TRIGGER2]: (data) => triggerAction(data),
    [ToMain.PRESENTATION_STATE]: (data) => presentationData.set(data),
    // TOP BAR
    [Main.MAXIMIZED]: (data) => windowState.set({ ...windowState, maximized: data }),
    // MEDIA CACHE
    [ToMain.CAPTURE_CANVAS]: (data) => captureCanvas(data),
    [ToMain.LESSONS_DONE]: (data) => lessonsLoaded.set({ ...get(lessonsLoaded), [data.showId]: data.status }),
    [ToMain.IMAGES_TO_SHOW]: (data) => createImageShow(data),
    [ToMain.RTMP_STATUS]: (data) => rtmpStatus.update((a) => ({ ...a, [data.outputId]: data.destinations })),
    [ToMain.STREAM_STATS]: (data) =>
        streamStats.update((a) => {
            if (!data.stats) delete a[data.outputId]
            else a[data.outputId] = data.stats
            return a
        }),
    [ToMain.ICECAST_STATUS]: (data) => icecastStatus.set(data),
    [ToMain.MEDIA_DOWNLOAD_PROGRESS]: (data) => {
        mediaDownloads.update((downloads) => {
            const newDownloads = new Map(downloads)
            const total = Math.max(1, data.total || 0)
            const progress = data.status === "complete" ? total : Math.min(data.progress || 0, total)
            if (data.status === "complete" || data.status === "error") {
                // Remove completed/errored downloads after a short delay
                setTimeout(() => {
                    mediaDownloads.update((d) => {
                        const updated = new Map(d)
                        updated.delete(data.url)
                        return updated
                    })
                }, 2000)
            }
            newDownloads.set(data.url, { progress, total, status: data.status, name: data.name })
            return newDownloads
        })
    },
    [ToMain.PDF_IMPORT_PROGRESS]: (data) => {
        pdfImports.update((imports) => {
            const updated = new Map(imports)
            updated.set(data.filePath, {
                name: data.name,
                progress: data.progress,
                total: data.total,
                status: data.status,
                message: data.message
            })

            if (data.status === "complete" || data.status === "error") {
                setTimeout(
                    () => {
                        pdfImports.update((current) => {
                            const cleaned = new Map(current)
                            cleaned.delete(data.filePath)
                            return cleaned
                        })
                    },
                    data.status === "error" ? 7000 : 3000
                )
            }

            return updated
        })
    },
    [ToMain.AUDIO_METADATA]: (data) => {
        audioData.update((a) => {
            a[data.filePath] = { metadata: data.metadata }
            return a
        })
    },

    // Companion dynamic value variables
    [ToMain.GET_DYNAMIC_VALUES]: (data) => {
        const variableData: { [key: string]: string } = {}
        data.forEach((key) => {
            variableData[key] = getDynamicValue(key).replaceAll("<br>", "\n")
        })

        // get "actual" variables
        Object.entries(get(variables)).forEach(([id, a]) => {
            if (!a.name) return
            let val = _getVariableValue(id)
            if (Array.isArray(val)) val = val[0]
            variableData[`variable_${getLabelId(a.name, false)}`] = val
        })

        // get timers
        Object.entries(get(timers)).forEach(([id, a]) => {
            if (!a.name) return
            const labelId = getLabelId(a.name, false)
            const currentTime = getCurrentTimerValue(a, { id }, new Date())
            const timeValue = `${currentTime < 0 ? "-" : ""}${joinTimeBig(typeof currentTime === "number" ? currentTime : 0)}`
            variableData[`timer_${labelId}`] = timeValue
            variableData[`timer_${labelId}_seconds`] = currentTime.toString()
            const activeTimer = get(activeTimers).find((timer) => timer.id === id)
            let status = "Stopped"
            if (activeTimer) {
                status = activeTimer.paused ? "Paused" : "Playing"
            }
            variableData[`timer_${labelId}_status`] = status
        })

        // timer status
        const anyActiveTimers = !!get(activeTimers).length
        const anyPlaying = get(activeTimers).find((a) => !a.paused)
        variableData.timer_status = anyPlaying ? "Playing" : anyActiveTimers ? "Paused" : "Stopped"

        return variableData
    },

    // CONNECTION
    // UNIFIED PROVIDER CALLBACKS
    [ToMain.PROVIDER_CONNECT]: (data) => {
        if (!data?.success) return

        providerConnections.update((c) => {
            c[data.providerId] = true
            return c
        })

        if (data.isFirstConnection) {
            newToast("main.finished")
        }
    },
    [ToMain.PROVIDER_PROJECTS]: async (data) => {
        if (!data.projects) return

        const replaceIds: { [key: string]: string } = {}
        const allShows = keysToID(get(shows))
        const songOrigin = get(contentProviderData)[data.providerId]?.songOrigin
        const origin = data.providerId

        // migrate legacy links & remove links to deleted shows
        await syncProviderItemLinks(data.providerId)

        // placeholder mode does not download any shows, uses only local shows or creates placeholders
        const placeholderMode = songOrigin === "placeholder"
        if (!placeholderMode) {
            // CREATE CATEGORY
            createCategory(data.categoryName)
        }

        function updateExistingShow(showId: string) {
            shows.update((a) => {
                if (!a[showId]) return a // should always exist

                a[showId].origin = origin
                return a
            })

            // update showsCache directly in case it's not yet saved to a local file
            showsCache.update((a) => {
                if (!a[showId]) return a

                a[showId].origin = origin
                return a
            })
        }

        // CREATE SHOWS
        const normalizeShowName = (name?: string) => (name || "").trim().replace(/\s+/g, " ").toLowerCase()
        const tempShows: { id: string; show: Show }[] = []
        for (const show of data.shows) {
            const id = show.id

            if (placeholderMode) {
                const link = getProviderItemLink(data.providerId, id)
                const showName = normalizeShowName(show?.name)
                const matched = allShows.find(({ id: sid }) => sid === (link?.showId || id)) || (showName ? allShows.find(({ id: sid, name }) => sid !== id && normalizeShowName(name) === showName) : null)
                if (matched) {
                    replaceIds[id] = matched.id
                    if (!link) setProviderItemLink(data.providerId, id, matched.id, "local")
                }
                continue
            }

            // if empty content and name is a scripture reference, generate slides from the active scripture
            const isEmptyContent = Object.keys(show.slides || {}).length === 0
            let isScriptureShow = false
            if (isEmptyContent) {
                const scriptureShow = await generateScriptureShowFromReference(show.name)
                if (scriptureShow) {
                    isScriptureShow = true
                    const originalId = show.id
                    const originalQuickAccess = show.quickAccess
                    Object.assign(show, scriptureShow)
                    show.id = originalId
                    if (originalQuickAccess) show.quickAccess = originalQuickAccess
                }
            }

            const onlineHash = hashProviderShow(show)
            const providerName = "the cloud"

            // first find any shows linked to the id
            const link = getProviderItemLink(data.providerId, id)
            const linkedShow = allShows.find(({ id: showId }) => showId === (link?.showId || id))
            // if provider item name is a scripture reference, and the name has changed, we should always use the provider version
            const changedName = link?.mode !== "manual" && isScriptureShow && linkedShow?.name !== show.name
            if (linkedShow && !changedName) {
                replaceIds[id] = linkedShow.id

                // if linked manually, always keep the chosen show
                if (link?.mode === "manual") continue

                // if unchanged in the cloud, never replace (preserve local changes)
                if (link?.hash && link.hash === onlineHash) continue

                // no need to use local show if it doesn't have any slide content
                // so if the name in provider changes, it will update (mostly for updating scripture references)
                await loadShows([linkedShow.id])
                const showData = get(showsCache)[linkedShow.id]
                const hasSlides = Object.keys(showData?.slides || {}).length > 0

                // global song origin setting has priority, then the stored link mode, otherwise ask (and remember)
                const mode = !hasSlides ? "online" : songOrigin || link?.mode
                const useLocal = mode ? mode === "local" : await confirmCustom(`This show already exists: ${linkedShow.name}.<br><br>Would you like to use the local version instead of the one from ${providerName}?`)
                setProviderItemLink(data.providerId, id, linkedShow.id, mode || (useLocal ? "local" : "online"), onlineHash)
                if (useLocal) continue

                downloadShow(linkedShow.id)
                continue
            }

            // find existing show with same name and ask to replace
            const showName = normalizeShowName(show?.name)
            const existingShow = showName ? allShows.find(({ id: existingId, name }) => existingId !== id && normalizeShowName(name) === showName) : null
            // const existingShowHasContent = existingShow && (await loadShows([existingShow.id])) && getSlidesText(get(showsCache)[existingShow.id].slides)
            if (existingShow && songOrigin !== "online") {
                const useLocal = songOrigin === "local" || (await confirmCustom(`There is an existing show with the same name: ${existingShow.name}.<br><br>Would you like to use the local version instead of the one from ${providerName}?`))
                if (useLocal) {
                    setProviderItemLink(data.providerId, id, existingShow.id, songOrigin ? undefined : "local", onlineHash)
                    replaceIds[id] = existingShow.id
                    updateExistingShow(existingShow.id)
                    continue
                }
            }

            const targetId = existingShow?.id || id
            replaceIds[id] = targetId

            // store link and cloud hash so unchanged items are never replaced on future syncs
            const nextMode = (existingShow && songOrigin !== "local") || songOrigin === "online" ? "online" : undefined
            setProviderItemLink(data.providerId, id, targetId, nextMode, onlineHash)

            downloadShow(targetId)

            // replace local show with provider song
            function downloadShow(showId: string) {
                // replace group names with existing global groups
                Object.values<Slide>(show.slides).forEach((slide) => {
                    if (slide.globalGroup || !slide.group) return

                    const globalGroup = getGlobalGroup(slide.group)
                    if (globalGroup) slide.globalGroup = globalGroup
                })

                // set modified to now, so it will update properly in history
                if (show.timestamps) show.timestamps.modified = Date.now()

                delete show.id
                tempShows.push({ id: showId, show: { ...show, origin, name: checkName(show.name, showId) } })
            }
        }
        // in placeholder mode provider shows are never imported
        if (!placeholderMode) setTempShows(tempShows)

        function createProviderProject(providerId: ContentProviderId, projectBase: Project) {
            const templateId = get(contentProviderData)[providerId]?.projectTemplate || ""
            if (!templateId) return projectBase

            let templateItems = clone(get(projectTemplates)[templateId]?.shows || [])
            let providerItems = clone(projectBase.shows || [])

            // project template first, then append the synced items (first to any placeholders, then to the end)
            templateItems = templateItems.map((item) => {
                if (item.type === "show_placeholder") {
                    const show = providerItems.shift()
                    if (show) return show
                }

                return item
            })

            projectBase.shows = [...templateItems, ...providerItems]
            return projectBase
        }

        const allProjects = get(projects)
        const allFolders = get(folders)
        const createdProjectIds: string[] = []
        const createdFolderIds = new Set<string>()
        const providerFolderId = `provider_${data.providerId}`
        const providerFolderName = data.categoryName || data.providerId
        function ensureFolder(folderId: string, parent: string, name: string) {
            const folder = allFolders[folderId]
            if (folder && !folder.deleted && folder.name === name && folder.parent === parent) return

            history({ id: "UPDATE", newData: { replace: { parent, name } }, oldData: { id: folderId }, location: { page: "show", id: "project_folder" } })
            allFolders[folderId] = { ...(allFolders[folderId] || {}), parent, name, deleted: false }
        }
        ensureFolder(providerFolderId, "/", providerFolderName)

        data.projects.forEach((currentProject) => {
            // CREATE PROJECT FOLDER
            const providerProjectFolderName = (currentProject.folderName || "").trim()
            const providerProjectFolderId = (currentProject.folderId || "").trim()
            const folderId = providerProjectFolderName ? (providerProjectFolderId ? `${providerFolderId}_${providerProjectFolderId}` : `${providerFolderId}_${getLabelId(providerProjectFolderName)}`) : ""
            if (folderId && !createdFolderIds.has(folderId)) {
                ensureFolder(folderId, providerFolderId, providerProjectFolderName)
                createdFolderIds.add(folderId)
            }

            // CREATE PROJECT
            const projectId = currentProject.id
            const existingProject = allProjects[projectId] && !allProjects[projectId].deleted ? allProjects[projectId] : null
            const projectBase: Project = {
                ...(existingProject || { created: currentProject.created }),
                name: currentProject.name,
                used: Date.now(), // show on top in last used list
                parent: folderId || providerFolderId,
                // the provider item stays known after its show is replaced, so links follow the item
                shows: (currentProject.items || []).map((a) => {
                    const item = { ...a, providerItemId: a.providerItemId || a.id }
                    return { ...item, providerHash: hashProviderProjectItem(item) }
                }),
                origin
            }
            const project = existingProject ? projectBase : createProviderProject(data.providerId, projectBase)

            // REPLACE IDS
            project.shows = project.shows.map((a) => {
                const mappedId = replaceIds[a.id] || a.id

                // in placeholder mode, unmatched provider shows become a show_placeholder item
                if (placeholderMode && a.type === "show" && !get(shows)[mappedId]) {
                    const showName = a.name || data.shows?.find((s) => s.id === a.id)?.name || "—"
                    return { type: "show_placeholder", id: uid(5), name: showName, scheduleLength: a.scheduleLength, providerItemId: a.providerItemId, providerHash: a.providerHash }
                }

                return { ...a, id: mappedId }
            })

            if (existingProject) project.shows = mergeProviderProjectItems(existingProject.shows || [], project.shows)
            else createdProjectIds.push(projectId)
            history({ id: "UPDATE", newData: { data: project }, oldData: { id: projectId }, location: { page: "show", id: "project" } })
        })

        // open closest to today (if newly created)
        const nextProject = data.projects.sort((a, b) => a.scheduledTo - b.scheduledTo)[0]
        if (nextProject && createdProjectIds.includes(nextProject.id)) {
            activeProject.set(nextProject.id)
            projectView.set(false)
        }
    },
    [ToMain.OPEN_FOLDER2]: (a) => {
        const receiveFOLDER = {
            MEDIA: () => addDrawerFolder(a, "media"), // menuClick
            AUDIO: () => addDrawerFolder(a, "audio") // menuClick
        }

        if (!receiveFOLDER[a.channel]) return
        receiveFOLDER[a.channel]()
    },
    [ToMain.IMPORT2]: (a) => {
        const mainData = a.data

        const receiveFilePathIMPORT = {
            // Media
            pdf: () => {
                const paths = mainData as string[]
                paths.forEach((path) => sendMain(Main.PDF_TO_IMAGE, { filePath: path }))

                // remove any PDFs with the same name from the Recommended project items list
                const importedNames = paths.map((p) => removeExtension(getFileName(p)).toLowerCase())
                recentFiles.update((a) => {
                    const toClear = a.all.filter((p) => getExtension(p) === "pdf" && importedNames.includes(removeExtension(getFileName(p)).toLowerCase()))
                    if (toClear.length) a.cleared = [...a.cleared, ...toClear]
                    return a
                })
                updateRecentlyAddedFiles()
            },
            powerkey: () => addToProject("ppt", mainData as string[])
        }
        if (a.channel === "song_folder") {
            void reviewSongFolder(mainData as { kind: string; files: any[] }[])
            return
        }
        if (mainData.find((dataValue) => typeof dataValue === "string")) {
            if (!receiveFilePathIMPORT[a.channel]) return
            receiveFilePathIMPORT[a.channel]()
            return
        }

        const data = mainData as { content: string; name?: string; extension?: string }[]

        const receiveIMPORT = {
            // My Worship
            myworship: () => importShow(data),
            myworship_project: () => importProject(data),
            myworship_template: () => importTemplate(data),
            myworship_overlay: () => importOverlay(data),
            myworship_theme: () => importSpecific(data, themes),
            myworship_action: () => importAction(data),
            myworship_stage: () => importStage(data),
            // Text
            txt: () => convertTexts(data),
            chordpro: () => convertChordPro(data),
            csv: () => convertCSV(data),
            powerpoint: () => convertPowerpoint(data),
            word: () => convertTexts(data),
            // Other programs
            propresenter: () => convertProPresenter(data as { content: any; name: string; extension: string }[]),
            easyworship: () => convertEasyWorship(data),
            videopsalm: () => convertVideopsalm(data),
            openlp: () => convertOpenLP(data),
            opensong: () => convertOpenSong(data),
            mediashout: () => convertMediaShout(data),
            quelea: () => convertQuelea(data),
            softprojector: () => convertSoftProjector(data),
            songbeamer: () => convertSongbeamerFiles(data),
            easyslides: () => convertEasyslides(data),
            verseview: () => convertVerseVIEW(data),
            // Media
            // Other
            calendar: () => convertCalendar(data),
            // Bibles
            BIBLE: () => importBibles(data)
        }

        if (!receiveIMPORT[a.channel]) return
        receiveIMPORT[a.channel]()
    },
    // Timecode
    [Main.TIMECODE_VALUE]: (data) => updateTimelineTime(data!),
    [Main.TIMECODE_STATUS]: (data) => updateTimelineStatus(data!),
    [Main.TIMECODE_AUDIO_DATA]: (data) => processTimecodeFrame(data!),

    // AI
    [ToMain.AI_STATUS]: (data) => aiSttStatus.set(data),
    [ToMain.AI_TRANSCRIPT]: (data) => Transcript.push(data),
    // LAN PC-to-PC control
    [ToMain.LAN_COMMAND]: (cmd) => {
        if (!LAN_CONTROL_FEATURE_ENABLED || !cmd || get(outLocked)) return
        if (cmd.action === "next_slide") OutputHelper.advanceOutputs("next")
        else if (cmd.action === "previous_slide") OutputHelper.advanceOutputs("previous")
        else if (cmd.action === "black") toggleBlackout()
        else if (cmd.action === "clear") clearAll(true)
        else if (cmd.action === "play_bible" && cmd.reference) void bibleFastEnter(cmd.reference, true, true)
        else if (cmd.action === "play_song" && cmd.query) {
            const q = cmd.query.toLowerCase().trim()
            const entries = Object.entries(get(shows) || {})
            const match =
                entries.find(([, s]) => (s?.name || "").toLowerCase() === q) ||
                entries.find(([, s]) => (s?.name || "").toLowerCase().startsWith(q)) ||
                entries.find(([, s]) => (s?.name || "").toLowerCase().includes(q))
            if (match) startShow(match[0])
        }
    }
}

async function reviewSongFolder(groups: { kind: string; files: any[] }[]) {
    const converters: { [kind: string]: (files: any[]) => void } = { txt: convertTexts, word: convertTexts, chordpro: convertChordPro, propresenter: convertProPresenter }
    const found: { id: string; show: Show }[] = []
    for (const { kind, files } of groups) {
        if (converters[kind]) found.push(...(await collectShows(() => converters[kind](files))))
    }

    if (!found.length) {
        alertMessage.set("No songs could be read from those files.")
        activePopup.set("alert")
        return
    }
    popupData.set({ popupTitle: "Review songs before importing", songs: reviewSongs(found, get(shows)) })
    activePopup.set("import_review")
}
