import { defaultBibleBookNames } from "../../converters/bibleReference"
import { parseBibleQuery } from "../../converters/bibleQuery"
import { get } from "svelte/store"
import { uid } from "uid"
import { sendMain } from "../../IPC/main"
import {
    actions,
    activeEdit,
    activePage,
    activePopup,
    activeProject,
    activeShow,
    activeStage,
    activeStyle,
    alertMessage,
    audioFolders,
    audioPlaylists,
    categories,
    currentOutputSettings,
    disabledServers,
    editMode,
    focusMode,
    folders,
    groups,
    mediaFolders,
    openScripture,
    openToolsTab,
    outLocked,
    outputs,
    overlays,
    ports,
    profiles,
    projects,
    projectView,
    quickSearchActive,
    refreshEditSlide,
    selected,
    selectedProfile,
    serverData,
    settingsTab,
    showRecentlyUsedProjects,
    showsCache,
    slidesOptions,
    sortedShowsList,
    stageShows,
    styles
} from "../../stores"
import { triggerFunction } from "../../utils/common"
import { startShow } from "../helpers/showActions"
import { translateText } from "../../utils/language"
import { getAccess } from "../../utils/profile"
import { formatSearch, showSearch } from "../../utils/search"
import { runAction } from "../actions/actions"
import { sortByClosestMatch } from "../actions/apiHelper"
import { menuClick } from "../context/menuClick"
import { openDrawer } from "../edit/scripts/edit"
import { addItem } from "../edit/scripts/itemHelpers"
import { slideItems, stageItems } from "../edit/values/items"
import { keysToID } from "../helpers/array"
import { duplicate } from "../helpers/clipboard"
import { history } from "../helpers/history"
import { setDrawerTabData } from "../helpers/historyHelpers"
import { addStageItem } from "../stage/stage"
import { Main } from "./../../../types/IPC/Main"
import { getMediaResults, showResult } from "./quicksearchData"

interface QuickSearchValue {
    type: keyof typeof triggerActions
    icon?: string
    id: string
    name: string
    color?: string
    aliasMatch: string | null
    description?: string
    data?: any
    category: string
}

const MAX_RESULTS_NORMAL = 5
const MAX_RESULTS_LARGE = 10

export type SearchCategory = "show" | "settings" | "stage" | "overlays" | "projects" | "actions" | "navigation" | "shows" | "media" | "audio" | "bible" | "items"
export const quickSearchCategoryNames: Record<SearchCategory, string> = {
    show: "formats.show",
    settings: "menu.settings",
    stage: "menu.stage",
    overlays: "tabs.overlays",
    projects: "guide_title.projects",
    actions: "tabs.actions",
    navigation: "settings.general",
    shows: "tabs.shows",
    media: "tabs.media",
    audio: "tabs.audio",
    bible: "tabs.scripture",
    items: "tools.items"
}

export async function quicksearch(searchValue: string, categoryFilter: null | SearchCategory = null) {
    const rawSearchValue = searchValue
    searchValue = formatSearch(searchValue)
    const values: QuickSearchValue[] = []
    const trimValues = (array: any[], max: number = MAX_RESULTS_NORMAL) => array.slice(0, max)
    const sort = (array: any[]) => sortByClosestMatch(array, searchValue)

    let currentCategory: SearchCategory = "show"
    const isVisible = (cat: SearchCategory) => {
        currentCategory = cat
        return categoryFilter ? categoryFilter === cat : true
    }

    // --- ACTIVE SHOW ---
    if (isVisible("show")) {
        if (get(activePage) === "show" && get(activeShow)?.type === "show") {
            addValues(trimValues(sort(getShowActions())), "custom_actions")
        }

        if (get(activePage) === "edit" && !get(activeEdit)?.id && get(activeShow)?.type === "show") {
            addValues(trimValues(sort(getEditActions())), "custom_actions")
        }

        const isEditMode = get(activePage) === "edit" && (get(activeEdit).slide !== undefined || get(activeEdit).type === "overlay" || get(activeEdit).type === "template")
        const isStageMode = get(activePage) === "stage" && get(activeStage).id

        if (isEditMode) {
            currentCategory = "items"
            const addItems = slideItems
                .flatMap((group) => group.items)
                .flatMap((item) => (item.children ? item.children : [item]))
                .map((item) => ({
                    id: item.id,
                    icon: item.icon,
                    name: translateText(item.title || item.label)
                }))

            addValues(trimValues(sort(addItems)), "add_item_edit")
        } else if (isStageMode) {
            currentCategory = "items"
            const stageId = get(activeStage).id || ""
            const stageShow = get(stageShows)[stageId] || {}
            const slideTextItemsCount = Object.values(stageShow.items || {}).filter((a: any) => a.type === "slide_text").length
            const addItems = stageItems
                .flatMap((group) => group.items)
                .flatMap((item) => (item.children ? item.children : [item]))
                .map((item) => {
                    let name = translateText(item.title || item.label)
                    if (item.id === "slide_text") {
                        name = slideTextItemsCount === 1 ? translateText("stage.next_slide_text") : translateText("items.slide_text") + (slideTextItemsCount > 1 ? ` (+${slideTextItemsCount})` : "")
                    }
                    return {
                        id: item.id,
                        icon: item.icon,
                        name
                    }
                })

            addValues(trimValues(sort(addItems)), "add_item_stage")
        }
    }

    // --- SETTINGS ---
    if (isVisible("settings")) {
        // outputs
        addValues(trimValues(sort(keysToID(get(outputs)))), "settings_output", "display_settings")

        // styles
        addValues(trimValues(sort(keysToID(get(styles)))), "settings_styles", "styles")

        // profiles
        addValues(trimValues(sort(keysToID(get(profiles)))), "settings_profiles", "profiles")
    }

    // --- STAGE LAYOUTS ---
    if (isVisible("stage")) {
        const stageLayouts = trimValues(sort(keysToID(get(stageShows))))
        addValues(stageLayouts, "stage_layout", "stage")
    }

    // --- OVERLAYS ---
    if (isVisible("overlays")) {
        const overlaysList = trimValues(sort(keysToID(get(overlays))))
        addValues(overlaysList, "overlay", "overlays")
    }

    // --- PROJECTS ---
    if (isVisible("projects")) {
        const projectsList = trimValues(sort(keysToID(get(projects))), MAX_RESULTS_LARGE)
        addValues(projectsList, "project", "project")
    }

    // --- ACTIONS ---
    if (isVisible("actions")) {
        const actionsList = trimValues(sort(keysToID(get(actions))), 2)
        addValues(actionsList, "action", "actions")
    }

    // --- NAVIGATION ---
    if (isVisible("navigation")) {
        // main pages
        addValues(trimValues(sort(getMainPages()), 2), "main_page")

        // drawer submenus
        addValues(trimValues(sort(getDrawerSubmenus()), 3), "drawer_submenu")

        // menu bar
        addValues(trimValues(sort(getMenubarItems()), 3), "context_menu")

        // popups
        addValues(trimValues(sort(getPopups()), 3), "popups")

        // settings
        addValues(trimValues(sort(getSettings()), 3), "settings")

        // connections
        addValues(sort(connectionsList), "settings_connection", "connection")
    }

    // --- SHOWS ---
    if (isVisible("shows")) {
        const allShows = get(sortedShowsList).filter((a) => !get(categories)[a.category || ""]?.isArchive)
        // const shows = fastSearch(searchValue, allShows)
        const shows = showSearch(rawSearchValue, allShows)
        const showsWithPreview = trimValues(shows, MAX_RESULTS_LARGE).map((show) => showResult(show, rawSearchValue))
        addValues(showsWithPreview, "show", "slide")
    }

    // --- MEDIA ---
    if (isVisible("media")) {
        const folderPaths = Object.values(get(mediaFolders)).map((a) => a.path!)
        const mediaResults = trimValues(await getMediaResults(searchValue, folderPaths), MAX_RESULTS_LARGE)
        addValues(mediaResults, "media")
    }

    // --- AUDIO ---
    if (isVisible("audio")) {
        // playlists
        const playlists = trimValues(sort(keysToID(get(audioPlaylists))))
        addValues(playlists, "audio_playlist", "playlist")

        // audio files
        const folderPaths = Object.values(get(audioFolders)).map((a) => a.path!)
        const audioMedia = trimValues(await getMediaResults(searchValue, folderPaths), MAX_RESULTS_LARGE)
        addValues(audioMedia, "media")
    }

    // --- BIBLE ---
    // only when the text reads as a reference ("jn 3:16", "Juan 3:16"); opens it in the Bible tab
    const reference = isVisible("bible") ? parseBibleQuery(rawSearchValue) : null
    if (reference) {
        const verses = reference.verses.length ? reference.verses : [1]
        const range = verses.length > 1 ? `${verses[0]}-${verses[verses.length - 1]}` : `${verses[0]}`
        addValues([{ id: "bible_" + rawSearchValue, name: `${defaultBibleBookNames[reference.book]} ${reference.chapter}:${range}`, data: { reference: { book: reference.book, chapter: reference.chapter, verses: [verses] } } }], "bible", "bible")
        values.unshift(values.pop()!)
    }

    return values

    function addValues(items: any[], type: keyof typeof triggerActions, icon: string = "") {
        const newValues: QuickSearchValue[] = items.map((a) => ({
            type,
            icon: a.icon || icon,
            id: a.id,
            name: a.name,
            color: a.color,
            data: a.data || null,
            aliasMatch: a.aliasMatch || null,
            description: a.description || null,
            category: currentCategory
        }))
        values.push(...newValues)
    }
}

const triggerActions = {
    custom_actions: (id: string, data: any) => {
        if (id === "layout") {
            duplicate({ id: "layout" })
            return
        }

        if (id === "textedit") {
            editMode.set(get(editMode) === "text_edit" ? "default" : "text_edit")
            return
        }

        if (data.toolsTab) {
            openToolsTab.set(data.toolsTab)
            return
        }

        if (data.globalGroup) {
            const show = get(showsCache)[get(activeShow)!.id]
            if (show?.locked) {
                alertMessage.set("show.locked")
                activePopup.set("alert")
                return
            }

            const profile = getAccess("shows")
            const readOnly = profile.global === "read" || profile[show?.category || ""] === "read"
            if (readOnly) {
                alertMessage.set("profile.locked")
                activePopup.set("alert")
                return
            }

            history({ id: "SLIDES", newData: { data: [{ ...data.globalGroup, id: uid() }] } })
            return
        }

        if (data.menuClick) {
            menuClick(data.menuClick)
            return
        }

        if (data.popup) {
            activePopup.set(id as any)
            return
        }

        if (data.view) {
            slidesOptions.set({ ...get(slidesOptions), mode: data.view })
            return
        }
    },
    add_item_edit: (id: string) => {
        if (id === "icon") {
            selected.set({ id: "slide_icon", data: [{ ...get(activeEdit) }] })
            activePopup.set("icon")
        } else {
            const textVal = id === "text" && get(activeEdit).type === "template" ? translateText("example.text") : ""
            if (id === "text") {
                addItem(id as any, null, {}, textVal)
            } else {
                addItem(id as any)
            }
        }
    },
    add_item_stage: (id: string) => {
        addStageItem(id)
    },
    settings_output: (id: string) => {
        currentOutputSettings.set(id)
        settingsTab.set("display_settings")
        activePage.set("settings")
    },
    settings_styles: (id: string) => {
        activeStyle.set(id)
        settingsTab.set("styles")
        activePage.set("settings")
    },
    settings_profiles: (id: string) => {
        selectedProfile.set(id)
        settingsTab.set("profiles")
        activePage.set("settings")
    },
    stage_layout: (id: string) => {
        activeStage.set({ id, items: [] })
        activePage.set("stage")
    },
    overlay: (id: string) => {
        if (get(activePage) === "edit") {
            activeEdit.set({ id, type: "overlay", items: [] })
            refreshEditSlide.set(true)
        } else {
            activeShow.set({ id, type: "overlay" })
            activePage.set("show")

            openDrawer("overlays")
        }
    },
    project: (id: string) => {
        showRecentlyUsedProjects.set(false)
        activeProject.set(id)
        projectView.set(false)
        activePage.set("show")
    },
    action: (id: string) => {
        const action = get(actions)[id]
        runAction(action, { source: "quicksearch" })
    },
    main_page: (id: string) => {
        if (id === "projects") {
            projectView.set(true)
            activePage.set("show")
            return
        }

        if (!top.includes(id)) {
            openDrawer(id)
            return
        }

        if (id === "settings") settingsTab.set("general")

        activePage.set(id as any)

        // if (id === "edit") openActiveShow()
    },
    drawer_submenu: (id: string) => {
        openDrawer(id)
    },
    context_menu: (id: string) => {
        menuClick(id)
    },
    popups: (id: string, data: any) => {
        if (id === "project") {
            projectView.set(true)
            activePage.set("show")
            history({
                id: "UPDATE",
                newData: { replace: { parent: get(folders)[get(projects)[get(activeProject) || ""]?.parent] ? get(projects)[get(activeProject) || ""]?.parent || "/" : "/" } },
                location: { page: "show", id: "project" }
            })
            return
        }

        if (data?.drawerTab) openDrawer(data.drawerTab)
        if (data?.settingsTab) {
            settingsTab.set(data.settingsTab)
            activePage.set("settings")
        }

        if (id === "overlay" || id === "template" || id === "effect" || id === "scene") {
            // make sure tab is opened before creating so rename input gets focused
            setTimeout(() => history({ id: "UPDATE", location: { page: "drawer", id } }))
            return
        }

        if (id === "output") {
            triggerFunction("create_output")
            return
        }
        if (id === "style") {
            triggerFunction("create_style")
            return
        }
        if (id === "profile") {
            triggerFunction("create_profile")
            return
        }

        if (id === "category") {
            history({ id: "UPDATE", location: { page: "drawer", id: "category_shows" } })
            return
        }

        if (id === "error_log") {
            sendMain(Main.OPEN_LOG)
            return
        }

        activePopup.set(id as any)
    },
    settings: (id: string) => {
        settingsTab.set(id as any)
        activePage.set("settings")
    },
    settings_connection: (id: string) => {
        enableConnection(id)

        settingsTab.set("connection")
        activePage.set("settings")

        activePopup.set(null)
        // let popup close first
        setTimeout(() => triggerFunction("open_connection_" + id), 110)
    },
    show: (id: string, _data: any, control: boolean) => {
        const currentIndex = get(activeShow)?.index

        const newShow: any = { id, type: "show" }
        activeShow.set(newShow)

        // ShowButton.svelte
        // if (type === "image" || type === "video") activeEdit.set({ id, type: "media", items: [] })
        if (get(activeEdit).id) activeEdit.set({ type: "show", slide: 0, items: [], showId: get(activeShow)?.id })

        if (get(activePage) === "edit") refreshEditSlide.set(true)
        else {
            activePage.set("show")

            // add to project
            if (control) {
                const newIndex = (currentIndex ?? get(projects)[get(activeProject) || ""]?.shows?.length - 1) + 1
                history({ id: "UPDATE", newData: { key: "shows", index: newIndex, data: { id } }, oldData: { id: get(activeProject) }, location: { page: "show", id: "project_ref" } })
                activeShow.set({ ...newShow, index: newIndex })
            }
        }
    },
    bible: (_id: string, data: any) => {
        openDrawer("scripture")

        if (data?.reference) openScripture.set({ ...data.reference, play: data.play })
    },
    audio_playlist: (id: string) => {
        openDrawer("audio")
        setDrawerTabData("audio", id)
    },
    media: (id: string, data: any) => {
        const path = id
        const type = data?.type

        if (type === "media" || type === "audio") activeEdit.set({ id: path, type: type === "audio" ? "audio" : "media", items: [] })

        const showRef: any = { id: path, type }
        showRef.name = data?.name || ""
        activeShow.set(showRef)

        activePage.set("show")
        if (get(focusMode)) focusMode.set(false)
    }
}

/** Show a song or verse in the preview, or send it to the screen. The search box stays open in between. */
export function runSongOrVerse(value: QuickSearchValue, live: boolean) {
    if (get(focusMode)) focusMode.set(false)
    if (value.type === "bible") return triggerActions.bible(value.id, { ...value.data, play: live })
    if (!live) return triggerActions.show(value.id, value.data, false)
    if (!get(outLocked)) startShow(value.id)
}

export function selectQuicksearchValue(value: QuickSearchValue, control: boolean) {
    if (!value) return

    if (!triggerActions[value.type]) {
        console.error("Unknown Quick search type:", value.type)
        return
    }

    if (get(focusMode) && value.id !== "focus_mode") focusMode.set(false)
    quickSearchActive.set(false)

    triggerActions[value.type](value.id, value.data, control)
}

// HELPERS

const translateNames = (array: any[]) => array.map((a) => ({ ...a, name: translateText(a.name) })).map(translateAliases)

function translateAliases(options: any) {
    options.aliases = (options.aliases || []).map(translateText)
    return options
}

const connectionsList = [
    { id: "remote", name: "RemoteShow", aliases: ["-Remote"] },
    { id: "stage", name: "StageShow", aliases: ["-Remote"] },
    { id: "controller", name: "ControlShow", aliases: ["-Remote"] },
    { id: "output_stream", name: "OutputShow", aliases: ["-Remote"] },
    { id: "companion", name: "API", aliases: ["Companion", "WebSocket", "REST", "OSC"] }
]

function enableConnection(id: string) {
    if (id === "companion") {
        serverData.update((c) => ({ ...c, companion: { ...(c.companion || {}), enabled: true } }))
        sendMain(Main.SERVER_DATA, get(serverData))
        sendMain(Main.WEBSOCKET_START, { port: get(ports).companion, password: get(serverData)?.companion?.password })
        return
    }

    const enabledByDefault = ["remote", "stage"].includes(id)
    const isEnabled = enabledByDefault ? get(disabledServers)[id] !== true : get(disabledServers)[id] === false
    if (isEnabled) return

    disabledServers.set({ ...get(disabledServers), [id]: false })
}

/// //

const top = ["show", "edit", "stage", "draw", "settings"]
const mainPages = [
    // top pages
    { id: "show", name: "menu.show", icon: "show", aliases: ["-Home"] },
    { id: "edit", name: "menu.edit", icon: "edit" },
    { id: "stage", name: "menu.stage", icon: "stage" },
    { id: "draw", name: "menu.draw", icon: "draw" },
    { id: "settings", name: "menu.settings", icon: "settings" },
    // drawer tabs
    { id: "shows", name: "tabs.shows", icon: "shows", aliases: ["category.song", "category.presentation", "-Library", "-Preview"] },
    { id: "media", name: "tabs.media", icon: "media", aliases: ["category.pictures", "category.videos", "-Photos", "-Images", "-Films"] },
    { id: "audio", name: "tabs.audio", icon: "audio", aliases: ["category.music", "media.volume", "audio.metronome", "audio.settings"] },
    { id: "overlays", name: "tabs.overlays", icon: "overlays", aliases: ["-Props", "-Alerts", "-Messages", "-Popups", "-Notices"] },
    { id: "templates", name: "tabs.templates", icon: "templates" },
    { id: "scripture", name: "tabs.scripture", icon: "scripture", aliases: ["-Bibles"] },
    { id: "calendar", name: "tabs.calendar", icon: "calendar", aliases: ["menu._title_calendar"] },
    { id: "functions", name: "tabs.functions", icon: "functions" },
    // other
    { id: "projects", name: "remote.projects", icon: "project", aliases: ["-Playlists", "-Schedules", "-Agendas", "-Services", "-Sermons", "-Events"] }
    // { id: "project", name: "remote.project", icon: "project" },
]

function getMainPages() {
    return translateNames(mainPages)
}

const menubarItems = [
    { id: "save", name: "actions.save", icon: "save" },
    { id: "import_more", name: "actions.import", icon: "import", aliases: ["-PDF", "-PowerPoint"] },
    { id: "export_more", name: "actions.export", icon: "export" },
    { id: "history", name: "popup.history", icon: "history", aliases: ["-Undo"] },
    { id: "shortcuts", name: "popup.shortcuts", icon: "shortcut", aliases: ["-Keyboard"] },
    { id: "about", name: "popup.about", icon: "info", aliases: ["-Report", "-Bug", "-Issue", "-Contact", "-Email", "-Translate", "-Donate"] },

    { id: "focus_mode", name: "actions.focus_mode", icon: "focus_mode" },
    { id: "fullscreen", name: "actions.fullscreen", icon: "fullscreen" }
]

function getMenubarItems() {
    return translateNames(menubarItems)
}

const drawerSubmenus = [
    // media
    { id: "online", name: "media.online", icon: "web" },
    { id: "media_inputs", name: "emitters.inputs", icon: "input", aliases: ["live.screens", "live.windows", "NDI®", "live.cameras"] },
    // audio
    { id: "audio_inputs", name: "emitters.inputs", icon: "input", aliases: ["live.microphones", "live.audio_streams"] },
    // overlays
    { id: "effects", name: "tabs.effects", icon: "effect" },
    // calendar
    { id: "action", name: "calendar.schedule_action", icon: "actions" },
    // functions
    { id: "actions", name: "tabs.actions", icon: "actions", aliases: ["-Macros"] },
    { id: "timer", name: "tabs.timers", icon: "timer" },
    { id: "variables", name: "tabs.variables", icon: "variable" },
    { id: "scenes", name: "tabs.scenes", icon: "scene" }
]

function getDrawerSubmenus() {
    // WIP categories etc.?
    return translateNames(drawerSubmenus)
}

const popups = [
    // general manage
    { id: "manage_groups", name: "popup.manage_groups", icon: "groups" },
    { id: "manage_metadata", name: "popup.manage_metadata", icon: "info" },
    { id: "manage_dynamic_values", name: "popup.manage_dynamic_values", icon: "dynamic" },
    { id: "manage_icons", name: "popup.manage_icons", icon: "star" },
    { id: "manage_colors", name: "popup.manage_colors", icon: "color" },
    //
    { id: "manage_emitters", name: "popup.manage_emitters", icon: "emitter", data: { drawerTab: "actions" } },
    { id: "transition", name: "popup.transition", icon: "transition" },
    // CREATE NEW
    { id: "show", name: "new.show", icon: "add", data: { drawerTab: "shows" }, aliases: ["-Create", "-New song", "-New presentation", "-Create song", "-Create presentation", "timer.create"] },
    { id: "action", name: "new.action", icon: "add", data: { drawerTab: "actions" }, aliases: ["-New macro"] },
    { id: "timer", name: "new.timer", icon: "add", data: { drawerTab: "timer" } },
    { id: "variable", name: "new.variable", icon: "add", data: { drawerTab: "variables" } },
    { id: "scene", name: "new.scene", icon: "add", data: { drawerTab: "scenes" } },
    { id: "audio_stream", name: "new.audio_stream", icon: "add", data: { drawerTab: "audio_inputs" } },
    { id: "output", name: "settings.new_output", icon: "add", data: { settingsTab: "display_settings" } },
    { id: "style", name: "new.style", icon: "add", data: { settingsTab: "styles" } },
    { id: "profile", name: "new.profile", icon: "add", data: { settingsTab: "profiles" } },
    { id: "edit_event", name: "new.event", icon: "add", data: { drawerTab: "calendar" } },
    { id: "edit_event", name: "new.event_action", icon: "add", data: { drawerTab: "action" } },
    // custom (no popup)
    { id: "category", name: "new.category", icon: "add", data: { drawerTab: "shows" } },
    { id: "project", name: "new.project", icon: "add", aliases: ["-New Playlist", "-New Schedule", "-New Agenda", "-New Service", "-New Sermon", "-New Event"] },
    { id: "overlay", name: "new.overlay", icon: "add", data: { drawerTab: "overlays" } },
    { id: "effect", name: "new.effect", icon: "add", data: { drawerTab: "effects" } },
    { id: "template", name: "new.template", icon: "add", data: { drawerTab: "templates" } },
    // logs
    { id: "error_log", name: "actions.open_error_log", icon: "document", data: { settingsTab: "other" }, aliases: ["-Freeze"] }
]

function getPopups() {
    return translateNames(popups)
}

const settings = [
    {
        id: "general",
        name: "settings.general",
        icon: "general",
        aliases: ["settings.language", "settings.use24hClock", "settings.disable_labels", "settings.full_colors", "settings.slide_number_keys", "settings.auto_shortcut_first_letter"]
    },
    { id: "display_settings", name: "settings.display_settings", icon: "display_settings", aliases: ["settings.active_style", "settings.output_screen", "settings.always_on_top", "NDI®", "OMT", "WebRTC", "RTMP", "-Livestream", "-Stage", "-HDMI"] },
    {
        id: "styles",
        name: "settings.styles",
        icon: "styles",
        aliases: ["-Looks", "edit.background_color", "edit.background_media", "popup.transition", "edit.media_fit", "settings.aspect_ratio", "settings.active_layers", "settings.lines", "settings.override_with_template", "settings.override_scripture_with_template", "meta.display_metadata"]
    },
    { id: "connection", name: "settings.connection", icon: "connection", aliases: ["-Network", "-LAN"] },
    {
        id: "files",
        name: "settings.files",
        icon: "files",
        aliases: ["settings.autosave", "settings.auto_backup", "settings.data_location", "settings.cloud", "-Cloud sync", "-Sync", "settings.backup_all", "settings.restore"]
    },
    { id: "profiles", name: "settings.profiles", icon: "profiles" },
    { id: "theme", name: "settings.theme", icon: "theme" }
    // { id: "other", name: "settings.other", icon: "other" }
]

function getSettings() {
    return translateNames(settings)
}

const showActions = [
    // { id: "verse", name: "new.slide", icon: "add", data: { globalGroup: { group: "", color: null, globalGroup: "verse", settings: {}, notes: "", items: [] } } },
    { id: "slide", name: "new.slide", icon: "add", data: { menuClick: "newSlide" }, aliases: ["-Add", "-Add slide"] },
    { id: "layout", name: "show.new_arrangement", icon: "add" },

    { id: "groups", name: "tools.groups", icon: "groups", data: { toolsTab: "groups" } },
    // { id: "media", name: "tools.media", icon: "media", data: { toolsTab: "media" } },
    { id: "metadata", name: "tools.metadata", icon: "info", data: { toolsTab: "metadata" } },
    { id: "recording", name: "example.recording", icon: "record", data: { toolsTab: "recording" } },
    { id: "notes", name: "tools.notes", icon: "notes", data: { toolsTab: "notes" } },

    { id: "next_timer", name: "popup.next_timer", icon: "clock", data: { popup: "next_timer" } },
    { id: "translate", name: "popup.translate", icon: "translate", data: { popup: "translate" }, aliases: ["-Translate", "-Language"] },

    { id: "grid", name: "show.grid", icon: "grid", data: { view: "grid" } },
    { id: "list", name: "show.list", icon: "list", data: { view: "list" } },
    { id: "lyrics", name: "show.lyrics", icon: "lyrics", data: { view: "lyrics" } },
    { id: "simple", name: "show.simple", icon: "simple", data: { view: "simple" } },
    { id: "groups", name: "show.groups", icon: "groups", data: { view: "groups" } },
    { id: "grouped", name: "show.grouped", icon: "grouped", data: { view: "grouped" } }
]

function getShowActions() {
    const globalGroups = Object.entries(get(groups)).map(([id, group]) => {
        let name = group.name
        if (group.default) name = translateText("groups." + group.name)
        const globalGroup = { group: name, color: group.color || null, globalGroup: id, settings: {}, notes: "", items: [] }
        return { id, name, color: group.color || null, icon: "groups", data: { globalGroup }, aliases: ["-Group"] }
    })

    // templates ?

    return [...translateNames(showActions), ...globalGroups]
}

const editActions = [
    { id: "slide", name: "new.slide", icon: "add", data: { menuClick: "newSlide" }, aliases: ["-Add", "-Add slide"] },

    { id: "textedit", name: "show.text", icon: "text" }

    // edit page specific: chords, dynamic values, conditions
]

function getEditActions() {
    return translateNames(editActions)
}
