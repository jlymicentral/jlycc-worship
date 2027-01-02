import type { ApiBibleAvailableVersion } from "../ApiBible"
import type { TeamChatRequest, TeamChatStatus, WebPage, WebRemoteStatus } from "../WebRemote"
import type { AiApp, AiSongResult } from "../AiApp"
import type { TeamApiRequest } from "../SavedKeys"
import type { DefaultBackground } from "../DefaultBackground"
import type { OnlineSongEntry, OnlineSongPreview, SongPackResult } from "../OnlineSong"
import type { AiCliStatus } from "../../electron/aiCliLogic"
import type { LanCommandPayload, LanControlStatus } from "../../electron/data/lanControl"
import type { Display } from "electron"
import type { ChatMessage, ChatResponse } from "../Chat"
import type { ExifData } from "exif"
import type { Stats } from "fs"
import type { Bible } from "json-bible/lib/Bible"
import type { CatalogBible } from "../BibleCatalog"
import type { S3Config } from "../../electron/cloud/s3/S3Client"
import type { S3PublicConfig } from "../../electron/cloud/S3SyncManager"
import type { SyncProviderId } from "../../electron/cloud/syncManager"
import type { ContentFile, ContentLibraryCategory, ContentProviderId, MediaLicense } from "../../electron/contentProviders/base/types"
import type { _store } from "../../electron/data/store"
import type { EncoderDetection } from "../../electron/streaming/encoderDetection"
import type { TimecodeMode } from "../../electron/timecode/timecode"
import type { PerformanceMetrics } from "../../electron/utils/performance"
import type { AIProviderId, AiKeyStatus, AiSetupOptions, EngineStatus, LLMCompleteResponse } from "../ai/Ai"
import type { SttEngineOptions } from "../ai/AiSettings"
import type { ErrorLog, FileFolder, LessonsData, LyricSearchResult, MainFilePaths, Media, MediaCodecInfo, OS, SpotifyState, Subtitle } from "../Main"
import type { Output } from "../Output"
import type { Folders, Projects } from "../Projects"
import type { Dictionary, Resolution, Themes } from "../Settings"
import type { Overlays, Show, Shows, Templates, TrimmedShows } from "../Show"
import type { ServerData } from "../Socket"
import type { StageLayouts } from "../Stage"
import type { Event } from "./../Calendar"
import type { History } from "./../History"
import type { SaveData, SaveListSyncedSettings } from "./../Save"

export const MAIN = "MAIN"

export enum Main {
    // DEV
    LOG = "LOG",
    IS_DEV = "IS_DEV",
    GET_CACHE_PATH = "GET_CACHE_PATH",
    // APP
    VERSION = "VERSION",
    GET_OS = "GET_OS",
    DEVICE_ID = "DEVICE_ID",
    GET_DEVICE_NAME = "GET_DEVICE_NAME",
    IP = "IP",
    CHECK_RAM_USAGE = "CHECK_RAM_USAGE",
    // STORES
    SETTINGS = "SETTINGS",
    SYNCED_SETTINGS = "SYNCED_SETTINGS",
    STAGE = "STAGE",
    PROJECTS = "PROJECTS",
    OVERLAYS = "OVERLAYS",
    TEMPLATES = "TEMPLATES",
    EVENTS = "EVENTS",
    MEDIA = "MEDIA",
    THEMES = "THEMES",
    DRIVE_API_KEY = "DRIVE_API_KEY",
    HISTORY = "HISTORY",
    USAGE = "USAGE",
    CACHE = "CACHE",
    // WINDOW
    CLOSE = "CLOSE",
    MAXIMIZE = "MAXIMIZE",
    MAXIMIZED = "MAXIMIZED",
    MINIMIZE = "MINIMIZE",
    FULLSCREEN = "FULLSCREEN",
    /////
    IMPORT = "IMPORT",
    IMPORT_FILES = "IMPORT_FILES",
    BIBLE = "BIBLE",
    SHOW = "SHOW",
    SAVE = "SAVE",
    BACKUPS = "BACKUPS",
    DELETE_BACKUP = "DELETE_BACKUP",
    TWO_LINES_BACKUP = "TWO_LINES_BACKUP",
    ///////////////////
    SPELLCHECK = "SPELLCHECK",
    ////
    SHOWS = "SHOWS",
    AUTO_UPDATE = "AUTO_UPDATE",
    AUTO_UPDATE_ENABLED = "AUTO_UPDATE_ENABLED",
    AUTO_UPDATE_CONSENT = "AUTO_UPDATE_CONSENT",
    AUTO_UPDATE_LIVE = "AUTO_UPDATE_LIVE",
    AUTO_UPDATE_ANSWERED = "AUTO_UPDATE_ANSWERED",
    AUTO_UPDATE_INSTALL_NOW = "AUTO_UPDATE_INSTALL_NOW",
    AUTO_UPDATE_CANCEL_INSTALL = "AUTO_UPDATE_CANCEL_INSTALL",
    URL = "URL",
    LANGUAGE = "LANGUAGE",
    GET_PATHS = "GET_PATHS",
    DATA_PATH = "DATA_PATH",
    UPDATE_DATA_PATH = "UPDATE_DATA_PATH",
    LOG_ERROR = "LOG_ERROR",
    OPEN_LOG = "OPEN_LOG",
    OPEN_CACHE = "OPEN_CACHE",
    OPEN_APPDATA = "OPEN_APPDATA",
    OPEN_FOLDER_PATH = "OPEN_FOLDER_PATH",
    OPEN_NOW_PLAYING = "OPEN_NOW_PLAYING",
    GET_STORE_VALUE = "GET_STORE_VALUE",
    SET_STORE_VALUE = "SET_STORE_VALUE",
    DELETE_SHOWS = "DELETE_SHOWS",
    DELETE_SHOWS_NI = "DELETE_SHOWS_NI",
    REFRESH_SHOWS = "REFRESH_SHOWS",
    GET_EMPTY_SHOWS = "GET_EMPTY_SHOWS",
    FULL_SHOWS_LIST = "FULL_SHOWS_LIST",
    GET_SCREENS = "GET_SCREENS",
    GET_WINDOWS = "GET_WINDOWS",
    GET_DISPLAYS = "GET_DISPLAYS",
    GET_GRAPHICS_DEVICES = "GET_GRAPHICS_DEVICES",
    GET_PERFORMANCE_METRICS = "GET_PERFORMANCE_METRICS",
    OUTPUT = "OUTPUT",
    DOES_MEDIA_EXIST = "DOES_MEDIA_EXIST",
    GET_THUMBNAIL = "GET_THUMBNAIL",
    SAVE_IMAGE = "SAVE_IMAGE",
    PDF_TO_IMAGE = "PDF_TO_IMAGE",
    READ_EXIF = "READ_EXIF",
    MEDIA_CODEC = "MEDIA_CODEC",
    MEDIA_TRACKS = "MEDIA_TRACKS",
    WEBSITE_CAPTURE = "WEBSITE_CAPTURE",
    DOWNLOAD_LESSONS_MEDIA = "DOWNLOAD_LESSONS_MEDIA",
    MEDIA_DOWNLOAD = "MEDIA_DOWNLOAD",
    MEDIA_IS_DOWNLOADED = "MEDIA_IS_DOWNLOADED",
    NOW_PLAYING = "NOW_PLAYING",
    NOW_PLAYING_UNSET = "NOW_PLAYING_UNSET",
    // MEDIA_BASE64 = "MEDIA_BASE64",
    READ_AUDIO_METADATA = "READ_AUDIO_METADATA",
    CAPTURE_SLIDE = "CAPTURE_SLIDE",
    ACCESS_CAMERA_PERMISSION = "ACCESS_CAMERA_PERMISSION",
    ACCESS_MICROPHONE_PERMISSION = "ACCESS_MICROPHONE_PERMISSION",
    ACCESS_SCREEN_PERMISSION = "ACCESS_SCREEN_PERMISSION",
    PPT_TO_PDF = "PPT_TO_PDF",
    SLIDESHOW_GET_APPS = "SLIDESHOW_GET_APPS",
    START_SLIDESHOW = "START_SLIDESHOW",
    PRESENTATION_CONTROL = "PRESENTATION_CONTROL",
    START = "START",
    STOP = "STOP",
    SERVER_DATA = "SERVER_DATA",
    WEB_REMOTE = "WEB_REMOTE",
    TEAM_CHAT = "TEAM_CHAT",
    WEBSOCKET_START = "WEBSOCKET_START",
    WEBSOCKET_STOP = "WEBSOCKET_STOP",
    MCP_PATH = "MCP_PATH",
    EASYWORSHIP_CHECK = "EASYWORSHIP_CHECK",
    EASYWORSHIP_ASKED = "EASYWORSHIP_ASKED",
    LEAD_SHEET_PDF = "LEAD_SHEET_PDF",
    AI_APPS = "AI_APPS",
    AI_CLI_STATUS = "AI_CLI_STATUS",
    AI_CLI_CONNECT = "AI_CLI_CONNECT",
    AI_CLI_DISCONNECT = "AI_CLI_DISCONNECT",
    LAN_CONTROL_STATUS = "LAN_CONTROL_STATUS",
    LAN_CONTROL_TOGGLE = "LAN_CONTROL_TOGGLE",
    LAN_CONTROL_PAIR = "LAN_CONTROL_PAIR",
    LAN_CONTROL_SEND = "LAN_CONTROL_SEND",
    LAN_CONTROL_UNPAIR = "LAN_CONTROL_UNPAIR",
    LAN_CONTROL_PAIRING_OPEN = "LAN_CONTROL_PAIRING_OPEN",
    LAN_CONTROL_PAIRING_CLOSE = "LAN_CONTROL_PAIRING_CLOSE",
    LAN_CONTROL_APPROVE = "LAN_CONTROL_APPROVE",
    LAN_CONTROL_DENY = "LAN_CONTROL_DENY",
    LAN_CONTROL_REVOKE_TRUSTED = "LAN_CONTROL_REVOKE_TRUSTED",
    LAN_CONTROL_REVOKE_ALL = "LAN_CONTROL_REVOKE_ALL",
    AI_FIND_SONG = "AI_FIND_SONG",
    YT_SEARCH_SONGS = "YT_SEARCH_SONGS",
    YT_EXTRACT_LYRICS = "YT_EXTRACT_LYRICS",
    SONG_SEARCH = "SONG_SEARCH",
    IS_LIVE = "IS_LIVE",
    API_TRIGGER = "API_TRIGGER",
    EMIT_OSC = "EMIT_OSC",
    CHAT_RESPONSE = "CHAT_RESPONSE",
    CHAT_MESSAGE = "CHAT_MESSAGE",
    GET_MIDI_OUTPUTS = "GET_MIDI_OUTPUTS",
    GET_MIDI_INPUTS = "GET_MIDI_INPUTS",
    SEND_MIDI = "SEND_MIDI",
    RECEIVE_MIDI = "RECEIVE_MIDI",
    CLOSE_MIDI = "CLOSE_MIDI",
    GET_HID_DEVICES = "GET_HID_DEVICES",
    RECEIVE_HID = "RECEIVE_HID",
    CLOSE_HID = "CLOSE_HID",
    GET_LYRICS = "GET_LYRICS",
    SEARCH_LYRICS = "SEARCH_LYRICS",
    RECORDER = "RECORDER",
    RESTORE = "RESTORE",
    SYSTEM_OPEN = "SYSTEM_OPEN",
    LOCATE_MEDIA_FILE = "LOCATE_MEDIA_FILE",
    GET_MEDIA_FOLDER_PATH = "GET_MEDIA_FOLDER_PATH",
    SET_MEDIA_FOLDER_PATH = "SET_MEDIA_FOLDER_PATH",
    GET_SIMILAR = "GET_SIMILAR",
    BUNDLE_MEDIA_FILES = "BUNDLE_MEDIA_FILES",
    MEDIA_FOLDER_COPY = "MEDIA_FOLDER_COPY",
    READ_BIBLES_FOLDER = "READ_BIBLES_FOLDER",
    BIBLE_CATALOG = "BIBLE_CATALOG",
    BIBLE_DOWNLOAD = "BIBLE_DOWNLOAD",
    BACKGROUNDS = "BACKGROUNDS",
    BACKGROUND_DOWNLOAD = "BACKGROUND_DOWNLOAD",
    BACKGROUND_REMOVE = "BACKGROUND_REMOVE",
    ONLINE_SONGS_LIST = "ONLINE_SONGS_LIST",
    ONLINE_SONG_FETCH = "ONLINE_SONG_FETCH",
    YOUTUBE_PLAYLIST_FETCH = "YOUTUBE_PLAYLIST_FETCH",
    ONLINE_VIDEO_SAVE = "ONLINE_VIDEO_SAVE",
    SONG_PACK = "SONG_PACK",
    SONG_PACK_SONG = "SONG_PACK_SONG",
    SONG_PACK_SHOWS = "SONG_PACK_SHOWS",
    BIBLE_BUNDLED = "BIBLE_BUNDLED",
    FILE_INFO = "FILE_INFO",
    READ_FOLDER = "READ_FOLDER",
    READ_FILE = "READ_FILE",
    OPEN_FOLDER = "OPEN_FOLDER",
    OPEN_FILE = "OPEN_FILE",
    // SYNC
    CAN_SYNC = "CAN_SYNC",
    GET_TEAMS = "GET_TEAMS",
    CLOUD_DATA = "CLOUD_DATA",
    CLOUD_SYNC = "CLOUD_SYNC",
    RESTORE_CLOUD_BACKUP = "RESTORE_CLOUD_BACKUP",
    S3_SYNC_GET_CONFIG = "S3_SYNC_GET_CONFIG",
    S3_SYNC_SET_CONFIG = "S3_SYNC_SET_CONFIG",
    // Provider-based routing
    PROVIDER_LOAD_SERVICES = "PROVIDER_LOAD_SERVICES",
    PROVIDER_CONNECTIONS = "PROVIDER_CONNECTIONS",
    PROVIDER_DISCONNECT = "PROVIDER_DISCONNECT",
    PROVIDER_STARTUP_LOAD = "PROVIDER_STARTUP_LOAD",
    // Content Library
    GET_CONTENT_PROVIDERS = "GET_CONTENT_PROVIDERS",
    GET_CONTENT_LIBRARY = "GET_CONTENT_LIBRARY",
    GET_PROVIDER_CONTENT = "GET_PROVIDER_CONTENT",
    CHECK_MEDIA_LICENSE = "CHECK_MEDIA_LICENSE",
    // Timecode
    TIMECODE_START = "TIMECODE_START",
    TIMECODE_STOP = "TIMECODE_STOP",
    TIMECODE_VALUE = "TIMECODE_VALUE",
    TIMECODE_AUDIO_DATA = "TIMECODE_AUDIO_DATA",
    TIMECODE_STATUS = "TIMECODE_STATUS",
    // Spotify
    SPOTIFY_GET_STATE = "SPOTIFY_GET_STATE",
    SPOTIFY_COMMAND = "SPOTIFY_COMMAND",
    // FFmpeg Download
    FFMPEG_CHECK = "FFMPEG_CHECK",
    FFMPEG_DOWNLOAD = "FFMPEG_DOWNLOAD",
    // Streaming encoder
    ENCODER_DETECT = "ENCODER_DETECT",
    SET_RTMP_ENCODER = "SET_RTMP_ENCODER",
    // AI
    AI_GET_MODELS = "AI_GET_MODELS",
    AI_GET_BIN = "AI_GET_BIN",
    AI_LISTEN_START = "AI_LISTEN_START",
    AI_LISTEN_STOP = "AI_LISTEN_STOP",
    AI_AUDIO_DATA = "AI_AUDIO_DATA",
    AI_GET_STATUS = "AI_GET_STATUS",
    AI_SETUP = "AI_SETUP",
    AI_SET_KEY = "AI_SET_KEY",
    AI_STT_SET_KEY = "AI_STT_SET_KEY",
    AI_STT_KEY_STATUS = "AI_STT_KEY_STATUS",
    TEAM_PROGRAMME_SET_KEY = "TEAM_PROGRAMME_SET_KEY",
    TEAM_PROGRAMME_KEY_STATUS = "TEAM_PROGRAMME_KEY_STATUS",
    TEAM_API_FETCH = "TEAM_API_FETCH",
    LIVE_SHARE_SET_KEY = "LIVE_SHARE_SET_KEY",
    LIVE_SHARE_KEY_STATUS = "LIVE_SHARE_KEY_STATUS",
    API_BIBLE_SET_KEY = "API_BIBLE_SET_KEY",
    API_BIBLE_KEY_STATUS = "API_BIBLE_KEY_STATUS",
    API_BIBLE_TEST_KEY = "API_BIBLE_TEST_KEY",
    API_BIBLE_CHAPTER = "API_BIBLE_CHAPTER",
    AI_KEY_STATUS = "AI_KEY_STATUS",
    AI_OPENROUTER_OAUTH = "AI_OPENROUTER_OAUTH",
    AI_LLM_COMPLETE = "AI_LLM_COMPLETE",
    AI_LLM_CANCEL = "AI_LLM_CANCEL",
    // Presenter Share
    PRESENTER_STATUS = "PRESENTER_STATUS",
    PRESENTER_START = "PRESENTER_START",
    PRESENTER_STOP = "PRESENTER_STOP",
    PRESENTER_CREATE_LINK = "PRESENTER_CREATE_LINK",
    PRESENTER_REVOKE_LINK = "PRESENTER_REVOKE_LINK",
    PRESENTER_UPDATE_LIVE = "PRESENTER_UPDATE_LIVE"
}

export interface MainSendPayloads {
    // DEV
    [Main.LOG]: any
    /////
    [Main.IMPORT]: { channel: string; format: { name: string; extensions: string[] } }
    [Main.IMPORT_FILES]: { id: string; paths: string[] }
    [Main.BIBLE]: { id: string; name: string }
    [Main.BIBLE_CATALOG]: { url?: string }
    [Main.BIBLE_DOWNLOAD]: { bible: CatalogBible; url?: string }
    [Main.BACKGROUNDS]: undefined
    [Main.BACKGROUND_DOWNLOAD]: { id: string }
    [Main.BACKGROUND_REMOVE]: { id: string }
    [Main.ONLINE_SONGS_LIST]: { url: string }
    [Main.ONLINE_SONG_FETCH]: { fileId: string; name?: string }
    [Main.YOUTUBE_PLAYLIST_FETCH]: { url: string }
    [Main.ONLINE_VIDEO_SAVE]: { type: "youtube" | "vimeo"; id: string }
    [Main.SONG_PACK]: { choose: boolean }
    [Main.SONG_PACK_SONG]: { pack: string; entry: string }
    [Main.SONG_PACK_SHOWS]: { pack: string; entries: string[] }
    [Main.BIBLE_BUNDLED]: undefined
    [Main.SHOW]: { id: string; name: string }
    [Main.SAVE]: SaveData
    ////////////
    [Main.DELETE_BACKUP]: { path: string }
    [Main.TWO_LINES_BACKUP]: { content?: string; done?: string }
    [Main.SPELLCHECK]: { addToDictionary?: string; fixSpelling?: string }
    [Main.URL]: string
    [Main.AUTO_UPDATE_ENABLED]: boolean
    [Main.AUTO_UPDATE_CONSENT]: boolean
    [Main.AUTO_UPDATE_LIVE]: boolean
    [Main.AUTO_UPDATE_ANSWERED]: undefined
    [Main.AUTO_UPDATE_INSTALL_NOW]: undefined
    [Main.AUTO_UPDATE_CANCEL_INSTALL]: undefined
    [Main.LANGUAGE]: { lang: string; strings: Dictionary }
    [Main.UPDATE_DATA_PATH]: { newPath: string; oldPath: string }
    [Main.LOG_ERROR]: ErrorLog
    [Main.OPEN_FOLDER_PATH]: string
    [Main.GET_STORE_VALUE]: { file: "config" | keyof typeof _store; key: string }
    [Main.SET_STORE_VALUE]: { file: "config" | keyof typeof _store; key: string; value: any }
    [Main.DELETE_SHOWS]: { shows: { id: string; name: string }[] }
    [Main.DELETE_SHOWS_NI]: { shows: TrimmedShows }
    [Main.GET_EMPTY_SHOWS]: { cached: Shows }
    [Main.OUTPUT]: "true" | "false"
    [Main.DOES_MEDIA_EXIST]: { path: string; creationTime?: number; noCache?: boolean }
    [Main.GET_THUMBNAIL]: { input: string; size: number }
    [Main.SAVE_IMAGE]: { id?: string; path?: string; base64?: string; buffer?: ArrayBuffer; filePath?: string[]; format?: "png" | "jpg"; openFolder?: boolean }
    [Main.PDF_TO_IMAGE]: { filePath: string }
    [Main.READ_EXIF]: { id: string }
    [Main.MEDIA_CODEC]: { path: string }
    [Main.MEDIA_TRACKS]: { path: string }
    [Main.WEBSITE_CAPTURE]: { id: string; action: "start" | "stop" | "input" | "nav" | "zoom" | "thumbnail" | "sync"; url?: string; width?: number; height?: number; input?: any; nav?: "back" | "forward" | "reload" | "home"; zoom?: number }
    [Main.DOWNLOAD_LESSONS_MEDIA]: LessonsData[]
    [Main.MEDIA_DOWNLOAD]: { url: string; contentFile?: any }
    [Main.MEDIA_IS_DOWNLOADED]: { url: string; contentFile?: any }
    [Main.NOW_PLAYING]: { filePath: string; name: string; unknownLang: string[]; format: string; duration: number }
    // [Main.MEDIA_BASE64]: { id: string; path: string }[]
    [Main.READ_AUDIO_METADATA]: { filePath: string }
    [Main.CAPTURE_SLIDE]: { output: { [key: string]: Output }; resolution: Resolution }
    [Main.START_SLIDESHOW]: { path: string; program: string }
    [Main.PRESENTATION_CONTROL]: { action: string }
    [Main.START]: { ports: { [key: string]: number }; max: number; disabled: { [key: string]: boolean }; data: { [key: string]: ServerData } }
    [Main.SERVER_DATA]: { [key: string]: any }
    [Main.WEB_REMOTE]: { id: WebPage; on?: boolean; data?: ServerData }
    [Main.TEAM_CHAT]: TeamChatRequest
    [Main.WEBSOCKET_START]: { port?: number; password?: string; allowLan?: boolean }
    [Main.MCP_PATH]: undefined
    [Main.EASYWORSHIP_CHECK]: undefined
    [Main.EASYWORSHIP_ASKED]: undefined
    [Main.LEAD_SHEET_PDF]: { name: string; html: string; pageSize: "A4" | "Letter" }
    [Main.AI_APPS]: { name: string; enabled?: boolean; control?: boolean } | undefined
    [Main.AI_CLI_STATUS]: undefined
    [Main.AI_CLI_CONNECT]: { url: string; key: string; apiWasOff: boolean }
    [Main.AI_CLI_DISCONNECT]: undefined
    [Main.LAN_CONTROL_STATUS]: undefined
    [Main.LAN_CONTROL_TOGGLE]: { enabled: boolean }
    [Main.LAN_CONTROL_PAIR]: { peerId: string; pin?: string }
    [Main.LAN_CONTROL_SEND]: { peerId: string; cmd: LanCommandPayload }
    [Main.LAN_CONTROL_UNPAIR]: { peerId: string }
    [Main.LAN_CONTROL_PAIRING_OPEN]: undefined
    [Main.LAN_CONTROL_PAIRING_CLOSE]: undefined
    [Main.LAN_CONTROL_APPROVE]: { peerId: string }
    [Main.LAN_CONTROL_DENY]: { peerId: string }
    [Main.LAN_CONTROL_REVOKE_TRUSTED]: { peerId: string }
    [Main.LAN_CONTROL_REVOKE_ALL]: undefined
    [Main.AI_FIND_SONG]: { query: string; cancelId?: string }
    [Main.YT_SEARCH_SONGS]: { query: string }
    [Main.YT_EXTRACT_LYRICS]: { url: string }
    [Main.SONG_SEARCH]: { site: string; query: string }
    [Main.API_TRIGGER]: { action: string; returnId: string; data: any }
    [Main.EMIT_OSC]: { signal: any; data: any }
    [Main.CHAT_RESPONSE]: ChatResponse
    [Main.CHAT_MESSAGE]: Pick<ChatMessage, "id" | "sender" | "direction" | "text" | "timestamp" | "metadata">
    [Main.GET_MIDI_OUTPUTS]: string[]
    [Main.GET_MIDI_INPUTS]: string[]
    [Main.SEND_MIDI]: any
    [Main.RECEIVE_MIDI]: any
    [Main.CLOSE_MIDI]: { id: string }
    [Main.GET_HID_DEVICES]: undefined
    [Main.RECEIVE_HID]: { path: string }
    [Main.CLOSE_HID]: { path: string }
    [Main.GET_LYRICS]: { song: LyricSearchResult }
    [Main.SEARCH_LYRICS]: { artist: string; title: string }
    [Main.RESTORE]?: { path: string }
    [Main.RECORDER]: { blob: ArrayBuffer; name: string; path?: string }
    [Main.SYSTEM_OPEN]: string

    [Main.LOCATE_MEDIA_FILE]: { filePath: string; folders: string[] }
    [Main.SET_MEDIA_FOLDER_PATH]: string
    [Main.GET_SIMILAR]: { paths: string[] }
    [Main.BUNDLE_MEDIA_FILES]: { openFolder?: boolean; outputPath?: string }
    [Main.MEDIA_FOLDER_COPY]: { paths: string[] }
    [Main.FILE_INFO]: string
    [Main.READ_FOLDER]: { path: string | string[]; depth?: number; generateThumbnails?: boolean; captureFolderContent?: boolean }
    [Main.READ_FILE]: { path: string }
    [Main.OPEN_FOLDER]: { channel: string; title?: string; path?: string }
    [Main.OPEN_FILE]: { id: string; channel: string; title?: string; filter: any; multiple: boolean; read?: boolean }
    // SYNC
    [Main.CAN_SYNC]?: { id: SyncProviderId }
    [Main.GET_TEAMS]?: { id: SyncProviderId }
    [Main.CLOUD_DATA]: { id: SyncProviderId; churchId: string; teamId: string }
    [Main.CLOUD_SYNC]: { id: SyncProviderId; churchId: string; teamId: string; method: "merge" | "read_only" | "upload" | "replace" }
    [Main.RESTORE_CLOUD_BACKUP]: { id: SyncProviderId; churchId: string; teamId: string }
    [Main.S3_SYNC_GET_CONFIG]: undefined
    [Main.S3_SYNC_SET_CONFIG]: S3Config | null
    // Provider-based routing
    [Main.PROVIDER_LOAD_SERVICES]: { providerId: ContentProviderId; cloudOnly?: boolean; data?: any }
    [Main.PROVIDER_DISCONNECT]: { providerId: ContentProviderId; scope?: string }
    [Main.PROVIDER_STARTUP_LOAD]: { providerId: ContentProviderId; scope?: string; data?: any; cloudOnly?: boolean }
    // Content Library
    [Main.GET_CONTENT_LIBRARY]: { providerId: ContentProviderId }
    [Main.GET_PROVIDER_CONTENT]: { providerId: ContentProviderId; key: string }
    [Main.CHECK_MEDIA_LICENSE]: { providerId: ContentProviderId; mediaId: string }
    // Timecode
    [Main.TIMECODE_START]: { type: "send" | "receive"; mode: TimecodeMode; framerate?: number; data?: any }
    [Main.TIMECODE_VALUE]: number
    [Main.TIMECODE_STATUS]: "play" | "pause" | "stop"
    [Main.TIMECODE_AUDIO_DATA]: { mode: TimecodeMode; buffer: Uint8Array }
    // Spotify
    [Main.SPOTIFY_GET_STATE]: undefined
    [Main.SPOTIFY_COMMAND]: { command: "playpause" | "next" | "prev" | "seek" | "setVolume" | "pause"; value?: number }
    // FFmpeg
    [Main.FFMPEG_CHECK]: undefined
    [Main.FFMPEG_DOWNLOAD]: undefined
    // Streaming encoder
    [Main.ENCODER_DETECT]: { force?: boolean } | undefined
    [Main.SET_RTMP_ENCODER]: { outputId: string; encoder: string }
    // AI
    [Main.AI_GET_MODELS]: { providerId: AIProviderId }
    [Main.AI_LISTEN_START]: { engine: string; engineOptions: SttEngineOptions }
    [Main.AI_AUDIO_DATA]: { buffer: Uint8Array }
    [Main.AI_GET_STATUS]: { engineId?: string; modelId?: string; customPath?: string } | undefined
    [Main.AI_SETUP]: AiSetupOptions
    [Main.AI_SET_KEY]: { providerId: AIProviderId; key: string }
    [Main.AI_STT_SET_KEY]: { key: string }
    [Main.AI_STT_KEY_STATUS]: undefined
    [Main.TEAM_PROGRAMME_SET_KEY]: { key: string }
    [Main.TEAM_PROGRAMME_KEY_STATUS]: undefined
    [Main.TEAM_API_FETCH]: TeamApiRequest
    [Main.LIVE_SHARE_SET_KEY]: { key: string }
    [Main.LIVE_SHARE_KEY_STATUS]: undefined
    [Main.API_BIBLE_SET_KEY]: { key: string }
    [Main.API_BIBLE_KEY_STATUS]: undefined
    [Main.API_BIBLE_TEST_KEY]: { key?: string } | undefined
    [Main.API_BIBLE_CHAPTER]: { bibleId?: string; bookNumber: number; chapterNumber: number }
    [Main.AI_KEY_STATUS]: undefined
    [Main.AI_OPENROUTER_OAUTH]: undefined
    [Main.AI_LLM_COMPLETE]: { providerId?: AIProviderId | "auto"; model?: string; paid?: boolean; noFallback?: boolean; cancelId?: string; options: { systemPrompt?: string; prompt: string; jsonSchema?: any; temperature?: number; maxTokens?: number; timeout?: number } }
    [Main.AI_LLM_CANCEL]: { cancelId: string }
    // Presenter Share
    [Main.PRESENTER_STATUS]: undefined
    [Main.PRESENTER_START]: { port?: number } | undefined
    [Main.PRESENTER_STOP]: undefined
    [Main.PRESENTER_CREATE_LINK]: { label?: string; expiresInHours?: number } | undefined
    [Main.PRESENTER_REVOKE_LINK]: { id: string }
    [Main.PRESENTER_UPDATE_LIVE]: { title?: string; currentSlide?: string; nextSlide?: string; itemText?: string; songKey?: string; slideIndex?: number; totalSlides?: number }
}

export interface MainReturnPayloads {
    [Main.IS_LIVE]: boolean
    // DEV
    [Main.IS_DEV]: boolean
    [Main.GET_CACHE_PATH]: string
    // APP
    [Main.VERSION]: string
    [Main.GET_OS]: OS
    [Main.DEVICE_ID]: string
    [Main.GET_DEVICE_NAME]: string
    [Main.IP]: string[]
    [Main.WEB_REMOTE]: WebRemoteStatus
    [Main.TEAM_CHAT]: Promise<TeamChatStatus>
    [Main.MCP_PATH]: string
    [Main.EASYWORSHIP_CHECK]: { content: { [table: string]: any[] } }[] | null
    [Main.EASYWORSHIP_ASKED]: void
    [Main.LEAD_SHEET_PDF]: Promise<{ path?: string; error?: string }>
    [Main.AI_APPS]: AiApp[]
    [Main.AI_CLI_STATUS]: AiCliStatus
    [Main.AI_CLI_CONNECT]: Promise<boolean>
    [Main.AI_CLI_DISCONNECT]: Promise<{ ok: boolean; apiWasOff: boolean }>
    [Main.LAN_CONTROL_STATUS]: LanControlStatus
    [Main.LAN_CONTROL_TOGGLE]: Promise<LanControlStatus>
    [Main.LAN_CONTROL_PAIR]: Promise<{ ok: boolean; error?: string }>
    [Main.LAN_CONTROL_SEND]: Promise<{ ok: boolean; error?: string }>
    [Main.LAN_CONTROL_UNPAIR]: boolean
    [Main.LAN_CONTROL_PAIRING_OPEN]: LanControlStatus
    [Main.LAN_CONTROL_PAIRING_CLOSE]: LanControlStatus
    [Main.LAN_CONTROL_APPROVE]: boolean
    [Main.LAN_CONTROL_DENY]: boolean
    [Main.LAN_CONTROL_REVOKE_TRUSTED]: boolean
    [Main.LAN_CONTROL_REVOKE_ALL]: boolean
    [Main.AI_FIND_SONG]: Promise<AiSongResult>
    [Main.YT_SEARCH_SONGS]: Promise<{ ok: boolean; results?: { videoId: string; title: string; channel: string; duration: string; thumbnail: string; url: string }[]; error?: string }>
    [Main.YT_EXTRACT_LYRICS]: Promise<{ ok: boolean; videoId?: string; title?: string; channel?: string; lyrics?: string; source?: "captions" | "gemini"; error?: string }>
    [Main.CHECK_RAM_USAGE]: { total: number; free: number; performanceMode: boolean }
    ///
    // [Main.SAVE]: { closeWhenFinished: boolean; customTriggers: any } | Promise<void>
    [Main.BACKUPS]: { path: string; name: string; date: number; size: number }[]
    [Main.TWO_LINES_BACKUP]: { path: string; content?: string } | null
    [Main.SHOWS]: TrimmedShows
    // STORES
    [Main.SYNCED_SETTINGS]: { [key in SaveListSyncedSettings]: any }
    [Main.STAGE]: StageLayouts
    [Main.PROJECTS]: { projects: Projects; folders: Folders; projectTemplates: Projects }
    [Main.OVERLAYS]: Overlays
    [Main.TEMPLATES]: Templates
    [Main.EVENTS]: { [key: string]: Event }
    [Main.MEDIA]: Media
    [Main.THEMES]: { [key: string]: Themes }
    [Main.DRIVE_API_KEY]: any
    [Main.HISTORY]: { undo: History[]; redo: History[] }
    [Main.USAGE]: any
    [Main.CACHE]: any
    // WINDOW
    [Main.CLOSE]: boolean | void
    [Main.MAXIMIZED]: boolean
    /////////////////////
    [Main.BIBLE]: { id: string; error?: string; content?: [string, Bible] }
    [Main.SHOW]: { id: string; error?: string; content?: [string, Show] }
    ///
    [Main.GET_DISPLAYS]: Display[]
    [Main.GET_PATHS]: MainFilePaths
    [Main.DATA_PATH]: string
    [Main.GET_STORE_VALUE]: any
    [Main.DELETE_SHOWS]: { deleted: string[] }
    [Main.DELETE_SHOWS_NI]: { deleted: string[] } | undefined
    [Main.GET_EMPTY_SHOWS]: Promise<{ id: string; name: string }[] | undefined>
    [Main.FULL_SHOWS_LIST]: string[]
    [Main.GET_SCREENS]: Promise<{ name: string; id: string }[]>
    [Main.GET_GRAPHICS_DEVICES]: Promise<{ value: string; label: string }[]>
    [Main.GET_PERFORMANCE_METRICS]: PerformanceMetrics
    [Main.GET_WINDOWS]: Promise<{ name: string; id: string }[]>
    [Main.DOES_MEDIA_EXIST]: Promise<{ path: string; exists: boolean; creationTime?: number }>
    [Main.GET_THUMBNAIL]: Promise<{ output: string; input: string; size: number }>
    // [Main.PDF_TO_IMAGE]: Promise<string[]>
    [Main.READ_EXIF]: Promise<{ id: string; exif: ExifData | undefined }>
    [Main.MEDIA_CODEC]: Promise<MediaCodecInfo>
    [Main.MEDIA_TRACKS]: Promise<{ path: string; tracks: Subtitle[] }>
    [Main.MEDIA_IS_DOWNLOADED]: Promise<{ path: string; buffer: Buffer | null; protectedUrl?: string | null; isDownloading?: boolean } | null>
    // [Main.MEDIA_BASE64]: { id: string; content: string }[]
    [Main.READ_AUDIO_METADATA]: Promise<any>
    [Main.CAPTURE_SLIDE]: Promise<{ base64: string } | null>
    [Main.SLIDESHOW_GET_APPS]: string[]
    [Main.GET_MIDI_OUTPUTS]: { name: string }[]
    [Main.GET_MIDI_INPUTS]: { name: string }[]
    [Main.GET_HID_DEVICES]: Promise<any[]>
    [Main.GET_LYRICS]: Promise<{ lyrics: string; source: string; title: string; artist: string }>
    [Main.SEARCH_LYRICS]: Promise<LyricSearchResult[] | null>
    [Main.GET_SIMILAR]: { path: string; name: string }[]
    [Main.RESTORE_CLOUD_BACKUP]: Promise<{ success: boolean; error?: string }>
    [Main.MEDIA_FOLDER_COPY]: Promise<boolean>
    [Main.LOCATE_MEDIA_FILE]: Promise<{ path: string; hasChanged: boolean } | null>
    [Main.GET_MEDIA_FOLDER_PATH]: string
    [Main.READ_BIBLES_FOLDER]: { path: string; name: string }[]
    [Main.BIBLE_CATALOG]: Promise<{ bibles?: CatalogBible[]; error?: string }>
    [Main.BIBLE_DOWNLOAD]: Promise<{ name?: string; error?: string }>
    [Main.BACKGROUNDS]: { folder: string; items: DefaultBackground[] }
    [Main.BACKGROUND_DOWNLOAD]: Promise<{ path?: string; error?: string }>
    [Main.BACKGROUND_REMOVE]: Promise<{ error?: string }>
    [Main.ONLINE_SONGS_LIST]: Promise<{ folderId?: string; songs?: OnlineSongEntry[]; error?: string }>
    [Main.ONLINE_SONG_FETCH]: Promise<{ id?: string; show?: Record<string, any>; preview?: OnlineSongPreview; error?: string }>
    [Main.ONLINE_VIDEO_SAVE]: Promise<{ path?: string; error?: string }>
    [Main.YOUTUBE_PLAYLIST_FETCH]: Promise<{ playlistId?: string; title?: string; videos?: { id: string; name: string }[]; skipped?: number; error?: string }>
    [Main.SONG_PACK]: Promise<SongPackResult>
    [Main.SONG_PACK_SONG]: Promise<{ id?: string; show?: Record<string, any>; preview?: OnlineSongPreview; error?: string }>
    [Main.SONG_PACK_SHOWS]: Promise<Record<string, { show?: Record<string, any> }>>
    [Main.BIBLE_BUNDLED]: Promise<{ bibles: { id: string; name: string; copyright: string }[]; error?: string }>
    [Main.FILE_INFO]: { path: string; stat: Stats; extension: string; folder: boolean } | null
    [Main.READ_FOLDER]: Promise<{ [key: string]: FileFolder }>
    [Main.READ_FILE]: { content: string }
    // SYNC
    [Main.CAN_SYNC]: Promise<boolean>
    [Main.GET_TEAMS]: Promise<{ id: string; churchId: string; name: string }[]>
    [Main.CLOUD_DATA]: Promise<boolean>
    [Main.CLOUD_SYNC]: Promise<{ success?: boolean; error?: string; changedFiles?: any[]; downloadedShowIds?: string[]; replacedShows?: string[] }>
    [Main.S3_SYNC_GET_CONFIG]: S3PublicConfig | null
    [Main.S3_SYNC_SET_CONFIG]: Promise<{ success: boolean; error?: string }>
    // Provider-based routing
    [Main.PROVIDER_CONNECTIONS]: { [key in ContentProviderId]?: boolean }
    [Main.PROVIDER_DISCONNECT]: { success: boolean }
    // Content Library
    [Main.GET_CONTENT_PROVIDERS]: { providerId: ContentProviderId; displayName: string; hasContentLibrary: boolean }[]
    [Main.GET_CONTENT_LIBRARY]: Promise<ContentLibraryCategory[]>
    [Main.GET_PROVIDER_CONTENT]: Promise<ContentFile[]>
    [Main.CHECK_MEDIA_LICENSE]: Promise<MediaLicense | null>
    // Timecode
    [Main.TIMECODE_VALUE]: number | void
    [Main.TIMECODE_AUDIO_DATA]: Buffer | void
    [Main.TIMECODE_STATUS]: "play" | "pause" | "stop" | void
    // Spotify
    [Main.SPOTIFY_GET_STATE]: Promise<SpotifyState | null>
    [Main.SPOTIFY_COMMAND]: Promise<boolean>
    // FFmpeg
    [Main.FFMPEG_CHECK]: Promise<{ installed: boolean; path?: string }>
    [Main.FFMPEG_DOWNLOAD]: Promise<{ success: boolean; error?: string }>
    // Streaming encoder
    [Main.ENCODER_DETECT]: Promise<EncoderDetection>
    // AI
    [Main.AI_GET_BIN]: Promise<{ path: string; name: string; size: number }[]>
    [Main.AI_LISTEN_START]: Promise<{ started: boolean; error?: string }>
    [Main.AI_GET_STATUS]: Promise<{ [key: string]: EngineStatus }>
    [Main.AI_SETUP]: Promise<boolean>
    [Main.AI_SET_KEY]: Promise<{ ok: boolean; error?: string }>
    [Main.AI_STT_SET_KEY]: { ok: boolean; error?: string }
    [Main.AI_STT_KEY_STATUS]: { hasKey: boolean; encryptionAvailable: boolean }
    [Main.TEAM_PROGRAMME_SET_KEY]: { ok: boolean; error?: string }
    [Main.TEAM_PROGRAMME_KEY_STATUS]: { hasKey: boolean; encryptionAvailable: boolean }
    [Main.TEAM_API_FETCH]: Promise<{ status: number; body: string }>
    [Main.LIVE_SHARE_SET_KEY]: { ok: boolean; error?: string }
    [Main.LIVE_SHARE_KEY_STATUS]: { hasKey: boolean; encryptionAvailable: boolean }
    [Main.API_BIBLE_SET_KEY]: { ok: boolean; error?: string }
    [Main.API_BIBLE_KEY_STATUS]: { hasKey: boolean; encryptionAvailable: boolean }
    [Main.API_BIBLE_TEST_KEY]: Promise<{ ok: boolean; bibleName?: string; abbreviation?: string; copyright?: string; available?: ApiBibleAvailableVersion[]; code?: string; error?: string }>
    [Main.API_BIBLE_CHAPTER]: Promise<{ ok: boolean; bibleId?: string; bookNumber?: number; chapterNumber?: number; reference?: string; abbreviation?: string; copyright?: string; verses?: { number: number; text: string }[]; cached?: boolean; code?: string; error?: string }>
    [Main.AI_KEY_STATUS]: Promise<AiKeyStatus>
    [Main.AI_OPENROUTER_OAUTH]: Promise<{ ok: boolean; error?: string }>
    [Main.AI_LLM_COMPLETE]: Promise<LLMCompleteResponse>
    [Main.AI_LLM_CANCEL]: void
    // Presenter Share
    [Main.PRESENTER_STATUS]: { running: boolean; host: string; port: number; shares: Array<{ id: string; label: string; createdAt: number; expiresAt: number; revokedAt: number | null; remainingText: string }>; funnel: { port: number; active: boolean; publicUrl: string; enableCmd: string; disableCmd: string; statusCmd: string; warning: string } }
    [Main.PRESENTER_START]: Promise<{ ok: boolean; host?: string; port?: number; error?: string }>
    [Main.PRESENTER_STOP]: Promise<{ ok: boolean }>
    [Main.PRESENTER_CREATE_LINK]: { id: string; label: string; expiresAt: number; remainingText: string; url: string }
    [Main.PRESENTER_REVOKE_LINK]: { ok: boolean }
    [Main.PRESENTER_UPDATE_LIVE]: void
}

///////////

export type ToMainSendValue2<ID extends Main> = ID extends keyof MainReturnPayloads ? MainReturnPayloads[ID] : never
export type MainSendValue<ID extends Main> = ID extends keyof MainSendPayloads ? MainSendPayloads[ID] : never

export type MainReceiveData<ID extends Main> = ID extends keyof MainSendPayloads ? MainSendPayloads[ID] : undefined
export type MainReceiveValue<ID extends Main = Main> = {
    channel: ID
    data: MainReceiveData<ID>
}

type MainHandler<ID extends Main> = (data: ID extends keyof MainSendPayloads ? MainSendPayloads[ID] : undefined, e: Electron.IpcMainEvent) => ID extends keyof MainReturnPayloads ? MainReturnPayloads[ID] : void
export type MainResponses = {
    [ID in Main]: MainHandler<ID>
}
