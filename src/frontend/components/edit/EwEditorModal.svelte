<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import Icon from "../helpers/Icon.svelte"

    export let kind: "song" | "theme" = "song"
    export let title = ""
    export let author = ""
    export let copyright = ""
    export let sections: { index: number; label: string; preview: string }[] = []
    export let activeSection = 0
    export let activeLeftTab: "words" | "slides" = "slides"
    export let applyToSchedule = true
    export let zoom = 100

    function portal(node: HTMLElement) {
        document.body.appendChild(node)
        return {
            destroy() {
                node.parentNode?.removeChild(node)
            }
        }
    }

    const dispatch = createEventDispatcher()

    const toolbarCenter = [
        { id: "text", label: "Text", icon: "text" },
        { id: "scripture", label: "Scripture", icon: "scripture" },
        { id: "shape", label: "Shape", icon: "square" },
        { id: "media", label: "Media", icon: "image" }
    ]
    const toolbarRight = [
        { id: "format", label: "Format", icon: "options" },
        { id: "animate", label: "Animate", icon: "transition" },
        { id: "presentation", label: "Presentation", icon: "presentation" }
    ]
</script>

<div use:portal class="ew-modal-scrim" role="dialog" aria-modal="true" aria-label={kind === "theme" ? "Theme Editor" : "Song Editor"}>
    <div class="ew-modal">
        <div class="ew-titlebar">
            <span class="ew-title">{kind === "theme" ? "Theme Editor" : "Song Editor"} - {title || "Untitled"}</span>
            <button type="button" class="ew-close" title="Close" on:click={() => dispatch("cancel")}>×</button>
        </div>

        <div class="ew-toolbar">
            <div class="ew-meta-fields">
                <input
                    type="text"
                    class="ew-field"
                    placeholder="Title"
                    aria-label="Title"
                    bind:value={title}
                    on:change={() => dispatch("metaChange", { title, author, copyright })}
                />
                {#if kind === "song"}
                    <input
                        type="text"
                        class="ew-field ew-field-sm"
                        placeholder="Author"
                        aria-label="Author"
                        bind:value={author}
                        on:change={() => dispatch("metaChange", { title, author, copyright })}
                    />
                    <input
                        type="text"
                        class="ew-field ew-field-sm"
                        placeholder="Copyright"
                        aria-label="Copyright"
                        bind:value={copyright}
                        on:change={() => dispatch("metaChange", { title, author, copyright })}
                    />
                {/if}
            </div>

            <div class="ew-tool-group">
                {#each toolbarCenter as btn}
                    <button type="button" class="ew-tool-btn" title={btn.label} on:click={() => dispatch("tool", btn.id)}>
                        <Icon id={btn.icon} size={1.15} white />
                        <span>{btn.label}</span>
                    </button>
                {/each}
            </div>

            <div class="ew-tool-group ew-tool-right">
                {#each toolbarRight as btn}
                    <button type="button" class="ew-tool-btn" title={btn.label} on:click={() => dispatch("tool", btn.id)}>
                        <Icon id={btn.icon} size={1.15} white />
                        <span>{btn.label}</span>
                    </button>
                {/each}
            </div>
        </div>

        <div class="ew-body">
            <aside class="ew-sidebar">
                <div class="ew-left-tabs">
                    {#if kind === "song"}
                        <button type="button" class:active={activeLeftTab === "words"} on:click={() => dispatch("leftTab", "words")}>Words</button>
                    {/if}
                    <button type="button" class:active={kind === "theme" || activeLeftTab === "slides"} on:click={() => dispatch("leftTab", "slides")}>Slides</button>
                </div>
                <div class="ew-section-list">
                    {#if sections.length === 0}
                        <div class="ew-section-card active">
                            <span class="ew-sec-num">1</span>
                            <span class="ew-sec-label">{kind === "theme" ? "Master" : "Slide 1"}</span>
                        </div>
                    {:else}
                        {#each sections as sec (sec.index)}
                            <button
                                type="button"
                                class="ew-section-card"
                                class:active={activeSection === sec.index}
                                on:click={() => dispatch("selectSection", sec.index)}
                            >
                                <span class="ew-sec-num">{sec.index + 1}</span>
                                <span class="ew-sec-body">
                                    <span class="ew-sec-label">{sec.label}</span>
                                    {#if sec.preview}
                                        <span class="ew-sec-preview">{sec.preview}</span>
                                    {/if}
                                </span>
                            </button>
                        {/each}
                    {/if}
                </div>
            </aside>

            <div class="ew-canvas-wrap">
                <slot />
            </div>
        </div>

        <div class="ew-footer">
            <label class="ew-apply-check">
                <input type="checkbox" bind:checked={applyToSchedule} />
                <span>Apply changes to items in schedule</span>
            </label>

            <div class="ew-zoom">
                <span>{zoom}%</span>
                <input type="range" min="20" max="200" step="5" bind:value={zoom} aria-label="Zoom" />
            </div>

            <div class="ew-actions">
                <button type="button" class="ew-btn" on:click={() => dispatch("apply")}>Apply</button>
                <button type="button" class="ew-btn ew-btn-ok" on:click={() => dispatch("ok")}>OK</button>
                <button type="button" class="ew-btn" on:click={() => dispatch("cancel")}>Cancel</button>
            </div>
        </div>
    </div>
</div>

<style>
    .ew-modal-scrim {
        position: fixed;
        inset: 0;
        z-index: 4000;
        background: rgba(0, 0, 0, 0.72);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
    }
    .ew-modal {
        width: min(1140px, 96vw);
        height: min(720px, 92vh);
        background: #2b2b2b;
        border: 1px solid #4a4a4a;
        border-radius: 6px;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        color: #e5e5e5;
    }
    .ew-titlebar {
        height: 30px;
        min-height: 30px;
        background: #383838;
        border-bottom: 1px solid #1e1e1e;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 10px;
        font-size: 12px;
        font-weight: 600;
    }
    .ew-close {
        border: none;
        background: transparent;
        color: #bdbdbd;
        font-size: 18px;
        line-height: 1;
        cursor: pointer;
        padding: 0 4px;
    }
    .ew-close:hover {
        color: #ffffff;
    }
    .ew-toolbar {
        background: #323232;
        border-bottom: 1px solid #1e1e1e;
        padding: 6px 10px;
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        flex-shrink: 0;
    }
    .ew-meta-fields {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 190px;
        max-width: 240px;
    }
    .ew-field {
        height: 24px;
        background: #1f1f1f;
        border: 1px solid #4a4a4a;
        border-radius: 3px;
        color: #f1f5f9;
        font-size: 12px;
        padding: 0 7px;
        outline: none;
    }
    .ew-field-sm {
        height: 21px;
        font-size: 11px;
    }
    .ew-field:focus {
        border-color: #3b82f6;
    }
    .ew-tool-group {
        display: flex;
        align-items: center;
        gap: 4px;
    }
    .ew-tool-right {
        margin-left: auto;
        border-left: 1px solid #444444;
        padding-left: 10px;
    }
    .ew-tool-btn {
        min-width: 54px;
        padding: 4px 7px;
        border: 1px solid transparent;
        border-radius: 4px;
        background: transparent;
        color: #d4d4d4;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 3px;
        font-size: 10px;
        cursor: pointer;
    }
    .ew-tool-btn:hover {
        background: #424242;
        border-color: #555555;
        color: #ffffff;
    }
    .ew-body {
        flex: 1;
        min-height: 0;
        display: flex;
        overflow: hidden;
    }
    .ew-sidebar {
        width: 220px;
        min-width: 180px;
        background: #262626;
        border-right: 1px solid #1e1e1e;
        display: flex;
        flex-direction: column;
    }
    .ew-left-tabs {
        display: flex;
        background: #333333;
        border-bottom: 1px solid #1e1e1e;
    }
    .ew-left-tabs button {
        border: none;
        border-right: 1px solid #242424;
        background: transparent;
        color: #bdbdbd;
        font-size: 11px;
        font-weight: 600;
        padding: 5px 12px;
        cursor: pointer;
    }
    .ew-left-tabs button.active {
        background: #4a4a4a;
        color: #ffffff;
    }
    .ew-section-list {
        flex: 1;
        overflow-y: auto;
        padding: 6px;
        display: flex;
        flex-direction: column;
        gap: 5px;
    }
    .ew-section-card {
        width: 100%;
        border: 1px solid #3f3f3f;
        border-radius: 4px;
        background: #1f1f1f;
        color: #d4d4d4;
        padding: 6px 8px;
        display: flex;
        align-items: flex-start;
        gap: 6px;
        text-align: left;
        cursor: pointer;
    }
    .ew-section-card.active {
        border-color: #3b82f6;
        background: #1e3a5f;
        color: #ffffff;
    }
    .ew-sec-num {
        font-size: 10px;
        font-weight: 700;
        color: #9ca3af;
        flex-shrink: 0;
    }
    .ew-sec-body {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }
    .ew-sec-label {
        font-size: 11px;
        font-weight: 600;
    }
    .ew-sec-preview {
        font-size: 10px;
        color: #9ca3af;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 155px;
    }
    .ew-canvas-wrap {
        flex: 1;
        min-width: 0;
        min-height: 0;
        position: relative;
        display: flex;
        flex-direction: column;
        background: #2b2b2b;
        overflow: hidden;
    }
    .ew-footer {
        height: 40px;
        min-height: 40px;
        background: #323232;
        border-top: 1px solid #1e1e1e;
        padding: 0 12px;
        display: flex;
        align-items: center;
        gap: 14px;
        font-size: 12px;
    }
    .ew-apply-check {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: #d4d4d4;
        cursor: pointer;
    }
    .ew-zoom {
        margin-left: auto;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 11px;
        color: #bdbdbd;
    }
    .ew-zoom input[type="range"] {
        width: 90px;
    }
    .ew-actions {
        display: inline-flex;
        align-items: center;
        gap: 6px;
    }
    .ew-btn {
        min-width: 66px;
        height: 26px;
        padding: 0 12px;
        border: 1px solid #4a4a4a;
        border-radius: 4px;
        background: #3d3d3d;
        color: #e5e5e5;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
    }
    .ew-btn:hover {
        background: #4d4d4d;
    }
    .ew-btn-ok {
        border-color: #2563eb;
        background: #2563eb;
        color: #ffffff;
    }
    .ew-btn-ok:hover {
        background: #1d4ed8;
    }
</style>
