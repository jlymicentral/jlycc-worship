<script lang="ts">
    import SmartSettings from "../../ai/components/settings/SmartSettings.svelte"
    import { activePage, settingsTab } from "../../stores"
    import MaterialButton from "../inputs/MaterialButton.svelte"
    import AudioGeneral from "./tabs/AudioGeneral.svelte"
    import AudioRouting from "./tabs/AudioRouting.svelte"
    import Connection from "./tabs/Connection.svelte"
    import Files from "./tabs/Files.svelte"
    import FilesButtons from "./tabs/FilesButtons.svelte"
    import General from "./tabs/General.svelte"
    import Other from "./tabs/Other.svelte"
    import OtherButtons from "./tabs/OtherButtons.svelte"
    import Outputs from "./tabs/Outputs.svelte"
    import OutputsGeneral from "./tabs/OutputsGeneral.svelte"
    import OutputsTabs from "./tabs/OutputsTabs.svelte"
    import Profiles from "./tabs/Profiles.svelte"
    import ProfilesButtons from "./tabs/ProfilesButtons.svelte"
    import ProfilesTabs from "./tabs/ProfilesTabs.svelte"
    import Styles from "./tabs/Styles.svelte"
    import StylesButtons from "./tabs/StylesButtons.svelte"
    import StylesTabs from "./tabs/StylesTabs.svelte"
    import Theme from "./tabs/Theme.svelte"
    import ThemeButtons from "./tabs/ThemeButtons.svelte"
    import ThemeTabs from "./tabs/ThemeTabs.svelte"

    type RailId =
        | "main_output"
        | "alternate_output"
        | "foldback"
        | "service_intervals"
        | "slide_labels"
        | "advanced"
        | "listen"
        | "share"
        | "ai"
        | "remote"
        | "audio"
        | "files"
        | "profiles"
        | "theme"

    type InnerTab = "general" | "song" | "scripture" | "presentations" | "transitions" | "alerts"

    const OUTPUT_PAGES: RailId[] = ["main_output", "alternate_output", "foldback"]
    const INNER_TABS: { id: InnerTab; label: string }[] = [
        { id: "general", label: "General" },
        { id: "song", label: "Song" },
        { id: "scripture", label: "Scripture" },
        { id: "presentations", label: "Presentations" },
        { id: "transitions", label: "Transitions" },
        { id: "alerts", label: "Alerts" }
    ]

    const SLIDE_LABELS = [
        { name: "BRIDGE", color: "#4e2a55", shortcut: "B, NUM ." },
        { name: "CHORUS", color: "#5f2f46", shortcut: "C" },
        { name: "END", color: "#1f2454", shortcut: "E, NUM ." },
        { name: "ENDING", color: "#4f1f21", shortcut: "E, NUM ." },
        { name: "INTERLUDE", color: "#274178", shortcut: "" },
        { name: "INTRO", color: "#24543d", shortcut: "I" },
        { name: "PRE-CHORUS", color: "#5a2f4b", shortcut: "R" },
        { name: "SLIDE", color: "#274178", shortcut: "" },
        { name: "TAG", color: "#4e2a55", shortcut: "T, NUM ." },
        { name: "VAMP", color: "#274178", shortcut: "" },
        { name: "VERSE", color: "#274178", shortcut: "V" }
    ]

    const RAIL_GROUPS: { id: string; items: { id: RailId; label: string }[] }[] = [
        {
            id: "outputs",
            items: [
                { id: "main_output", label: "Main Output" },
                { id: "alternate_output", label: "Alternate Output" },
                { id: "foldback", label: "Foldback" }
            ]
        },
        {
            id: "service",
            items: [
                { id: "service_intervals", label: "Service Intervals" },
                { id: "slide_labels", label: "Slide Labels" }
            ]
        },
        {
            id: "system",
            items: [{ id: "advanced", label: "Advanced" }]
        },
        {
            id: "myworship",
            items: [
                { id: "listen", label: "Listen" },
                { id: "share", label: "Share" },
                { id: "ai", label: "AI" },
                { id: "remote", label: "Remote" }
            ]
        }
    ]

    let activeRail: RailId = "main_output"
    let innerTab: InnerTab = "general"
    let advancedSection: "general" | "other" | "files" | "audio" | "profiles" | "theme" = "general"
    let previewOutput = false
    let showGlobalOutputOptions = false
    let showGlobalAudioOptions = false

    // Keep deep-links like `settingsTab.set("connection")` working seamlessly (e.g., from Lane 2 Remote button)
    $: syncFromStore($settingsTab)
    let lastSyncedStoreTab = ""
    function syncFromStore(tab: string) {
        if (!tab || tab === lastSyncedStoreTab) return
        lastSyncedStoreTab = tab
        if (tab === "connection") activeRail = "remote"
        else if (tab === "ai") activeRail = "ai"
        else if (tab === "display_settings") {
            activeRail = "main_output"
            innerTab = "general"
        } else if (tab === "styles") {
            activeRail = "main_output"
            innerTab = "song"
        } else if (tab === "audio") {
            activeRail = "advanced"
            advancedSection = "audio"
        } else if (tab === "files") {
            activeRail = "advanced"
            advancedSection = "files"
        } else if (tab === "profiles") {
            activeRail = "advanced"
            advancedSection = "profiles"
        } else if (tab === "theme") {
            activeRail = "advanced"
            advancedSection = "theme"
        } else if (tab === "other") {
            activeRail = "advanced"
            advancedSection = "other"
        }
    }

    function selectRail(id: RailId) {
        activeRail = id
        if (id === "remote") settingsTab.set("connection")
        else if (id === "ai") settingsTab.set("ai")
        else if (OUTPUT_PAGES.includes(id)) settingsTab.set("display_settings")
        else if (id === "advanced") settingsTab.set("general")
        lastSyncedStoreTab = $settingsTab
    }

    function closeModal() {
        activePage.set("show")
    }

    $: isOutputPage = OUTPUT_PAGES.includes(activeRail)
    $: isFoldbackPreview = activeRail === "foldback" || activeRail === "service_intervals" || activeRail === "slide_labels" || activeRail === "advanced"
</script>

<div class="mw-settings-backdrop" role="presentation">
    <div class="mw-settings-modal" role="dialog" aria-label="Settings">
        <header class="mw-modal-header">
            <span class="mw-modal-title">Settings</span>
            <button class="mw-close-x" title="Close" on:click={closeModal}>✕</button>
        </header>

        <div class="mw-modal-body">
            <!-- LEFT RAIL -->
            <aside class="mw-rail">
                <nav class="mw-rail-nav">
                    {#each RAIL_GROUPS as group, gi}
                        {#if gi > 0}
                            <div class="mw-rail-sep" />
                        {/if}
                        {#each group.items as item}
                            <button class="mw-rail-btn" class:active={activeRail === item.id} on:click={() => selectRail(item.id)}>
                                {item.label}
                            </button>
                        {/each}
                    {/each}
                </nav>

                <!-- BOTTOM-LEFT MINI PREVIEW -->
                <div class="mw-preview-box">
                    <div class="mw-mini-screen" class:foldback={isFoldbackPreview}>
                        {#if isFoldbackPreview}
                            <div class="mini-clock">05:28</div>
                        {:else}
                            <div class="mini-tag">12, 5</div>
                        {/if}
                        <div class="mini-lyrics">
                            song text line one<br />
                            song text line two<br />
                            song text line three<br />
                            song text line four
                        </div>
                        {#if isFoldbackPreview}
                            <div class="mini-footer-bar">next line</div>
                        {/if}
                    </div>
                </div>
            </aside>

            <!-- RIGHT CONTENT -->
            <section class="mw-content">
                {#if isOutputPage}
                    <div class="mw-inner-tabs">
                        {#each INNER_TABS as t}
                            <button class="mw-inner-tab" class:active={innerTab === t.id} on:click={() => (innerTab = t.id)}>
                                {t.label}
                            </button>
                        {/each}
                    </div>

                    <div class="mw-scroll">
                        {#if innerTab === "general"}
                            <div class="mw-section-head">
                                <span>{activeRail === "main_output" ? "Main Output" : activeRail === "alternate_output" ? "Alternate Output" : "Foldback"} — General</span>
                                <MaterialButton on:click={() => (showGlobalOutputOptions = !showGlobalOutputOptions)}>
                                    {showGlobalOutputOptions ? "Output Details" : "Global Options"}
                                </MaterialButton>
                            </div>
                            {#if showGlobalOutputOptions}
                                <OutputsGeneral />
                            {:else}
                                <Outputs />
                            {/if}
                        {:else if innerTab === "song" || innerTab === "scripture" || innerTab === "presentations"}
                            <div class="mw-section-head">
                                <span>{innerTab === "song" ? "Song Layout & Styles" : innerTab === "scripture" ? "Scripture Layout & Styles" : "Presentation Layout & Styles"}</span>
                                <StylesButtons />
                            </div>
                            <Styles />
                        {:else if innerTab === "transitions"}
                            <!-- TODO(lane-7): wire per-output Slide/Black/Clear/Logo transitions to output styles -->
                            <div class="mw-section-head"><span>Transitions</span></div>
                            <div class="mw-disabled-panel">
                                <p class="mw-note">Per-output transition presets (Slide / Black / Clear / Logo) will be wired in a follow-up lane.</p>
                                <label class="mw-field">Blend <select disabled><option>Fade</option></select></label>
                                <label class="mw-field">Duration (ms) <input type="number" value="500" disabled /></label>
                            </div>
                        {:else if innerTab === "alerts"}
                            <!-- TODO(lane-7): wire per-output alert banner placement and font -->
                            <div class="mw-section-head"><span>Alerts</span></div>
                            <div class="mw-disabled-panel">
                                <p class="mw-note">Per-output alert banner styling will be wired in a follow-up lane. Use the Alerts button in the toolbar to send live alerts.</p>
                                <label class="mw-field"><input type="checkbox" disabled /> Show alerts on this output</label>
                            </div>
                        {/if}
                    </div>

                    {#if innerTab === "general" && !showGlobalOutputOptions}
                        <div class="mw-subbar"><OutputsTabs /></div>
                    {:else if innerTab === "song" || innerTab === "scripture" || innerTab === "presentations"}
                        <div class="mw-subbar"><StylesTabs /></div>
                    {/if}
                {:else if activeRail === "service_intervals"}
                    <!-- TODO(lane-7): persist service intervals in app store -->
                    <div class="mw-section-head"><span>Service Intervals — Service start and stop times</span></div>
                    <div class="mw-scroll">
                        <table class="mw-table">
                            <thead>
                                <tr><th>Day</th><th>Start Time</th><th>Stop Time</th></tr>
                            </thead>
                            <tbody>
                                <tr><td colspan="3" class="mw-muted">No service intervals configured yet.</td></tr>
                            </tbody>
                        </table>
                        <div class="mw-table-actions">
                            <button class="mw-btn" disabled>Add Service Interval</button>
                        </div>
                    </div>
                {:else if activeRail === "slide_labels"}
                    <!-- TODO(lane-7): bind slide labels & shortcuts to group templates -->
                    <div class="mw-section-head"><span>Slide Labels and Shortcuts</span></div>
                    <div class="mw-scroll">
                        <table class="mw-table">
                            <thead>
                                <tr><th>Label</th><th>Color</th><th>Shortcut</th></tr>
                            </thead>
                            <tbody>
                                {#each SLIDE_LABELS as lbl}
                                    <tr>
                                        <td><span class="mw-label-chip" style="background:{lbl.color};">{lbl.name}</span></td>
                                        <td><span class="mw-swatch" style="background:{lbl.color};" /></td>
                                        <td><input class="mw-shortcut" type="text" value={lbl.shortcut} disabled /></td>
                                    </tr>
                                {/each}
                            </tbody>
                        </table>
                        <div class="mw-table-actions">
                            <button class="mw-btn" disabled>Add Label</button>
                        </div>
                    </div>
                {:else if activeRail === "advanced"}
                    <div class="mw-inner-tabs">
                        {#each [
                            { id: "general", label: "General" },
                            { id: "other", label: "Other" },
                            { id: "files", label: "Files" },
                            { id: "audio", label: "Audio" },
                            { id: "profiles", label: "Profiles" },
                            { id: "theme", label: "Theme" }
                        ] as sec}
                            <button class="mw-inner-tab" class:active={advancedSection === sec.id} on:click={() => (advancedSection = sec.id)}>
                                {sec.label}
                            </button>
                        {/each}
                    </div>
                    <div class="mw-scroll">
                        {#if advancedSection === "general"}
                            <General />
                        {:else if advancedSection === "other"}
                            <Other />
                        {:else if advancedSection === "files"}
                            <Files />
                        {:else if advancedSection === "audio"}
                            <div class="mw-section-head">
                                <span>Audio</span>
                                <MaterialButton on:click={() => (showGlobalAudioOptions = !showGlobalAudioOptions)}>
                                    {showGlobalAudioOptions ? "Routing" : "Global Options"}
                                </MaterialButton>
                            </div>
                            {#if showGlobalAudioOptions}
                                <AudioGeneral />
                            {:else}
                                <AudioRouting />
                            {/if}
                        {:else if advancedSection === "profiles"}
                            <div class="mw-section-head"><span>Profiles</span><ProfilesButtons /></div>
                            <Profiles />
                        {:else if advancedSection === "theme"}
                            <div class="mw-section-head"><span>Theme</span><ThemeButtons /></div>
                            <Theme />
                        {/if}
                    </div>
                    {#if advancedSection === "files"}
                        <div class="mw-subbar"><FilesButtons /></div>
                    {:else if advancedSection === "other"}
                        <div class="mw-subbar"><OtherButtons /></div>
                    {:else if advancedSection === "profiles"}
                        <div class="mw-subbar"><ProfilesTabs /></div>
                    {:else if advancedSection === "theme"}
                        <div class="mw-subbar"><ThemeTabs /></div>
                    {/if}
                {:else if activeRail === "listen"}
                    <!-- TODO(lane-8): wire offline whisper.cpp Listen settings -->
                    <div class="mw-section-head"><span>Listen (Scripture Detection)</span></div>
                    <div class="mw-scroll mw-disabled-panel">
                        <p class="mw-note">Offline speech-to-scripture settings will be wired in a follow-up lane.</p>
                        <label class="mw-field"><input type="checkbox" disabled /> Enable microphone listening</label>
                        <label class="mw-field"><input type="checkbox" checked disabled /> Always ask operator before displaying</label>
                    </div>
                {:else if activeRail === "share"}
                    <!-- TODO(lane-9): wire Presenter Share settings -->
                    <div class="mw-section-head"><span>Share (Presenter Control)</span></div>
                    <div class="mw-scroll mw-disabled-panel">
                        <p class="mw-note">Presenter share links and expiry controls will be wired in a follow-up lane.</p>
                        <label class="mw-field">Link Expiry <select disabled><option>4 days (max)</option></select></label>
                    </div>
                {:else if activeRail === "ai"}
                    <div class="mw-section-head"><span>AI</span></div>
                    <div class="mw-scroll"><SmartSettings /></div>
                {:else if activeRail === "remote"}
                    <div class="mw-section-head"><span>Remote &amp; Connections</span></div>
                    <div class="mw-scroll"><Connection /></div>
                {/if}
            </section>
        </div>

        <footer class="mw-modal-footer">
            <label class="mw-preview-toggle">
                <input type="checkbox" bind:checked={previewOutput} />
                Preview Output
            </label>
            <div class="mw-footer-actions">
                <button class="mw-btn primary" on:click={closeModal}>OK</button>
                <button class="mw-btn" on:click={closeModal}>Cancel</button>
            </div>
        </footer>
    </div>
</div>

<style>
    .mw-settings-backdrop {
        position: fixed;
        inset: 0;
        z-index: 60;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgb(0 0 0 / 0.58);
        padding: 18px;
    }

    .mw-settings-modal {
        display: flex;
        flex-direction: column;
        width: min(940px, 100%);
        height: min(650px, calc(100vh - 36px));
        background: #2e2f30;
        color: #e4e6e8;
        border: 1px solid #18191a;
        border-radius: 6px;
        box-shadow: 0 20px 60px rgb(0 0 0 / 0.65);
        overflow: hidden;
        font-size: 13px;
    }

    .mw-modal-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        height: 36px;
        padding: 0 12px;
        background: linear-gradient(180deg, #434446 0%, #37383a 100%);
        border-bottom: 1px solid #1d1e1f;
        user-select: none;
    }

    .mw-modal-title {
        font-weight: 600;
        font-size: 13px;
        color: #e4e6e8;
    }

    .mw-close-x {
        border: none;
        background: transparent;
        color: #c4c7c9;
        cursor: pointer;
        padding: 2px 6px;
        border-radius: 3px;
    }
    .mw-close-x:hover {
        background: rgb(255 255 255 / 0.12);
        color: #fff;
    }

    .mw-modal-body {
        display: flex;
        flex: 1;
        min-height: 0;
    }

    .mw-rail {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        width: 210px;
        min-width: 210px;
        background: #252627;
        border-right: 1px solid #18191a;
    }

    .mw-rail-nav {
        display: flex;
        flex-direction: column;
        overflow-y: auto;
        padding: 4px 0;
    }

    .mw-rail-sep {
        height: 1px;
        margin: 6px 10px;
        background: #3d3e40;
    }

    .mw-rail-btn {
        display: flex;
        align-items: center;
        width: 100%;
        padding: 8px 14px;
        border: none;
        background: transparent;
        color: #d6d8da;
        font-size: 13px;
        text-align: left;
        cursor: pointer;
    }
    .mw-rail-btn:hover {
        background: rgb(255 255 255 / 0.06);
    }
    .mw-rail-btn.active {
        background: #3b78e7;
        color: #fff;
        font-weight: 500;
    }

    .mw-preview-box {
        padding: 10px;
        border-top: 1px solid #3a3b3d;
    }

    .mw-mini-screen {
        position: relative;
        aspect-ratio: 16 / 9;
        width: 100%;
        background: linear-gradient(135deg, #1b65a7 0%, #0e345c 60%, #1d75c0 100%);
        border: 1px solid #111;
        border-radius: 2px;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
    }
    .mw-mini-screen.foldback {
        background: #000;
    }

    .mini-tag {
        position: absolute;
        top: 3px;
        right: 3px;
        background: #c62828;
        color: #fff;
        font-size: 8px;
        font-weight: 700;
        padding: 1px 4px;
    }

    .mini-clock {
        position: absolute;
        top: 2px;
        right: 2px;
        background: #424242;
        color: #fff;
        font-size: 8px;
        padding: 1px 4px;
    }

    .mini-lyrics {
        color: #fff;
        font-size: 9px;
        line-height: 1.2;
        text-align: center;
        font-weight: 700;
        text-shadow: 0 1px 2px #000;
    }

    .mini-footer-bar {
        position: absolute;
        bottom: 0;
        left: 0;
        right: 0;
        background: #4f4f4f;
        color: #fff;
        font-size: 7px;
        padding: 1px 4px;
    }

    .mw-content {
        display: flex;
        flex-direction: column;
        flex: 1;
        min-width: 0;
        background: #333436;
    }

    .mw-inner-tabs {
        display: flex;
        gap: 2px;
        padding: 6px 10px 0;
        background: #2b2c2e;
        border-bottom: 1px solid #1f2021;
    }

    .mw-inner-tab {
        padding: 7px 13px;
        border: 1px solid #202122;
        border-bottom: 2px solid transparent;
        border-radius: 3px 3px 0 0;
        background: #363739;
        color: #c8cacd;
        font-size: 12.5px;
        cursor: pointer;
    }
    .mw-inner-tab:hover {
        background: #404143;
    }
    .mw-inner-tab.active {
        background: #454648;
        color: #fff;
        border-bottom-color: #3b78e7;
    }

    .mw-section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 7px 12px;
        background: #424345;
        border-bottom: 1px solid #242526;
        font-weight: 600;
        font-size: 12.5px;
        color: #d7d9db;
    }

    .mw-scroll {
        flex: 1;
        overflow-y: auto;
        padding: 14px 16px;
    }

    .mw-subbar {
        border-top: 1px solid #222324;
        background: #2a2b2d;
    }

    .mw-disabled-panel {
        display: flex;
        flex-direction: column;
        gap: 12px;
        opacity: 0.78;
    }

    .mw-note {
        margin: 0;
        color: #aeb1b5;
        font-size: 12px;
    }

    .mw-field {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 12.5px;
    }

    .mw-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12.5px;
    }
    .mw-table th,
    .mw-table td {
        padding: 6px 8px;
        border-bottom: 1px solid #262728;
        text-align: left;
    }
    .mw-table th {
        background: #292a2c;
        color: #bfc2c5;
    }

    .mw-label-chip {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 2px;
        color: #fff;
        font-size: 11px;
        font-weight: 600;
    }

    .mw-swatch {
        display: inline-block;
        width: 34px;
        height: 16px;
        border: 1px solid #111;
        border-radius: 2px;
    }

    .mw-shortcut {
        width: 120px;
        padding: 2px 6px;
        background: #262728;
        color: #c7c9cc;
        border: 1px solid #1a1b1c;
        border-radius: 2px;
    }

    .mw-table-actions {
        display: flex;
        justify-content: flex-end;
        margin-top: 12px;
    }

    .mw-muted {
        color: #9ea1a5;
        font-style: italic;
    }

    .mw-modal-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        height: 46px;
        padding: 0 14px;
        background: #2c2d2e;
        border-top: 1px solid #1c1d1e;
    }

    .mw-preview-toggle {
        display: flex;
        align-items: center;
        gap: 6px;
        color: #c8cacd;
        font-size: 12.5px;
        cursor: pointer;
    }

    .mw-footer-actions {
        display: flex;
        gap: 8px;
    }

    .mw-btn {
        min-width: 78px;
        height: 28px;
        padding: 0 14px;
        background: #3d3e40;
        color: #e4e6e8;
        border: 1px solid #1a1b1c;
        border-radius: 4px;
        cursor: pointer;
    }
    .mw-btn:hover:not(:disabled) {
        background: #4b4c4f;
    }
    .mw-btn:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .mw-btn.primary {
        border-color: #3b78e7;
    }
</style>
