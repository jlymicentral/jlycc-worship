<script lang="ts">
    import { newToast } from "../../../utils/common"
    import { moveLiveKeyToMain } from "../../../utils/liveShareStore"
    import { readClipboardText } from "../../helpers/caretHelper"
    import { onMount } from "svelte"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../../IPC/main"
    import { outputs, special } from "../../../stores"
    import { makeQrDataUrl } from "../../../utils/qr"
    import { getTextLines } from "../../edit/scripts/textStyle"
    import { getFirstActiveOutput } from "../../helpers/output"
    import { _show } from "../../helpers/shows"

    interface ShareEntry {
        id: string
        label: string
        createdAt: number
        expiresAt: number
        revokedAt: number | null
        remainingText: string
    }

    interface FunnelInfo {
        port: number
        active: boolean
        publicUrl: string
        enableCmd: string
        disableCmd: string
        statusCmd: string
        warning: string
    }

    let running = false
    let host = "127.0.0.1"
    let port = 8785
    let shares: ShareEntry[] = []
    let funnel: FunnelInfo = {
        port: 8785,
        active: false,
        publicUrl: "",
        enableCmd: "tailscale funnel --bg 8785",
        disableCmd: "tailscale funnel --bg off",
        statusCmd: "tailscale funnel status",
        warning: ""
    }

    let busy = false
    let errorMsg = ""
    let labelInput = "Preacher"
    let expiryHours = 24
    let lastCreatedUrl = ""
    let lastCreatedQr = ""
    let copiedKey = ""
    let liveKeyNotice = ""
    let teamKeyInput = ""
    let teamKeyBusy = false
    let hasTeamKey = false
    let teamKeyEncAvailable = true
    let teamKeyNotice = ""

    let liveKeyInput = ""
    let hasLiveKey = false
    $: teamProgrammeBaseUrl = String($special?.teamProgrammeBaseUrl || "")

    function updateTeamBaseUrl(e: Event) {
        const value = (e.target as HTMLInputElement).value.trim()
        special.update((a) => ({ ...a, teamProgrammeBaseUrl: value }))
    }

    async function refreshTeamKeyStatus() {
        const res = await requestMain(Main.TEAM_PROGRAMME_KEY_STATUS).catch(() => null)
        if (res) {
            hasTeamKey = Boolean(res.hasKey)
            teamKeyEncAvailable = Boolean(res.encryptionAvailable)
        }
    }

    async function saveTeamKey(key: string) {
        teamKeyBusy = true
        teamKeyNotice = ""
        const res = await requestMain(Main.TEAM_PROGRAMME_SET_KEY, { key }).catch(() => ({ ok: false, error: "Could not save key." }))
        teamKeyBusy = false
        if (!res?.ok) {
            teamKeyNotice = res?.error || "Could not save key."
            return
        }
        hasTeamKey = Boolean(key.trim())
        teamKeyInput = ""
        teamKeyNotice = hasTeamKey ? "Read API key saved securely." : "Read API key cleared."
    }

    async function refreshLiveKeyStatus() {
        await moveLiveKeyToMain()
        hasLiveKey = Boolean((await requestMain(Main.LIVE_SHARE_KEY_STATUS).catch(() => null))?.hasKey)
    }

    async function saveLiveKey(key: string) {
        const res = await requestMain(Main.LIVE_SHARE_SET_KEY, { key }).catch(() => null)
        liveKeyNotice = !res?.ok ? res?.error || "Could not save key." : key.trim() ? "Saved securely." : "Cleared."
        if (!res?.ok) return
        hasLiveKey = Boolean(key.trim())
        liveKeyInput = ""
    }

    async function pasteKey(set: (text: string) => void) {
        const text = await readClipboardText()
        if (text) set(text)
        else newToast("Nothing to paste.")
    }

    async function refreshStatus() {
        try {
            const st = await requestMain(Main.PRESENTER_STATUS)
            running = Boolean(st?.running)
            host = st?.host || "127.0.0.1"
            port = st?.port || 8785
            shares = Array.isArray(st?.shares) ? st.shares : []
            if (st?.funnel) funnel = st.funnel
        } catch (err: any) {
            errorMsg = err?.message || "Could not load presenter server status."
        }
    }

    function pushLiveSlide() {
        if (!running) return
        const out = getFirstActiveOutput()
        const outSlide = out?.out?.slide
        if (!outSlide?.id) {
            sendMain(Main.PRESENTER_UPDATE_LIVE, {
                title: "",
                currentSlide: "",
                nextSlide: "",
                itemText: "",
                slideIndex: -1,
                totalSlides: 0
            })
            return
        }
        const showRef = _show(outSlide.id)
        const show = showRef.get()
        const slides = show?.slides || {}
        const layoutRef = showRef.layouts([outSlide.layout]).ref()[0] || []
        const idx = outSlide.index ?? -1
        const currentSlideObj = slides[layoutRef[idx]?.id]
        const nextSlideObj = slides[layoutRef[idx + 1]?.id]
        const currentSlide = currentSlideObj ? getTextLines(currentSlideObj).join("\n") : ""
        const nextSlide = nextSlideObj ? getTextLines(nextSlideObj).join("\n") : ""
        const itemText = layoutRef
            .map((r: any) => {
                const s = slides[r.id]
                return s ? getTextLines(s).join("\n") : ""
            })
            .filter(Boolean)
            .join("\n\n")

        sendMain(Main.PRESENTER_UPDATE_LIVE, {
            title: show?.name || "",
            currentSlide,
            nextSlide,
            itemText,
            slideIndex: idx,
            totalSlides: layoutRef.length
        })
    }

    $: if (running && $outputs) {
        pushLiveSlide()
    }

    async function toggleServer() {
        busy = true
        errorMsg = ""
        try {
            if (running) {
                await requestMain(Main.PRESENTER_STOP)
                lastCreatedUrl = ""
                lastCreatedQr = ""
            } else {
                const res = await requestMain(Main.PRESENTER_START, { port: Number(port) || 8785 })
                if (!res?.ok) errorMsg = res?.error || "Failed to start presenter server."
            }
            await refreshStatus()
            if (running) pushLiveSlide()
        } finally {
            busy = false
        }
    }

    async function generateLink() {
        busy = true
        errorMsg = ""
        try {
            const clampedHours = Math.min(96, Math.max(1, Number(expiryHours) || 24))
            expiryHours = clampedHours
            const created = await requestMain(Main.PRESENTER_CREATE_LINK, {
                label: labelInput.trim() || "Preacher",
                expiresInHours: clampedHours
            })
            lastCreatedUrl = created.url
            lastCreatedQr = makeQrDataUrl(created.url)
            pushLiveSlide()
            await refreshStatus()
        } catch (err: any) {
            errorMsg = err?.message || "Failed to generate link."
        } finally {
            busy = false
        }
    }

    async function revoke(id: string) {
        busy = true
        errorMsg = ""
        try {
            await requestMain(Main.PRESENTER_REVOKE_LINK, { id })
            await refreshStatus()
        } finally {
            busy = false
        }
    }

    async function copyText(text: string, key: string) {
        try {
            await navigator.clipboard.writeText(text)
            copiedKey = key
            setTimeout(() => {
                if (copiedKey === key) copiedKey = ""
            }, 1500)
        } catch {
            errorMsg = "Clipboard copy failed."
        }
    }

    onMount(() => {
        refreshStatus()
        refreshTeamKeyStatus()
        refreshLiveKeyStatus()
    })
</script>

<div class="share-panel">
    <div class="share-card" data-testid="team-programme-settings">
        <div class="share-card-title">Team Dashboard Programme</div>
        <div class="share-sub">Paste the Read API key (<code>mwt_...</code>) from myworship.jlycc.org/team → Members &amp; Invite. Used when you click Open programme and Share to Band.</div>
        <div class="share-copy-row">
            <input type="password" autocomplete="off" bind:value={teamKeyInput} placeholder={hasTeamKey ? "Key saved securely — paste new key to replace" : "Read API key (mwt_...)"} aria-label="Team Dashboard Read API key" on:copy|preventDefault on:cut|preventDefault on:dragstart|preventDefault />
            <button type="button" class="share-btn" aria-label="Paste Team Dashboard key" disabled={teamKeyBusy} on:click={() => pasteKey((text) => (teamKeyInput = text))}>Paste</button>
            <button type="button" class="share-btn primary" disabled={teamKeyBusy || !teamKeyInput.trim()} on:click={() => saveTeamKey(teamKeyInput)}>Save key</button>
            {#if hasTeamKey}
                <button type="button" class="share-btn" disabled={teamKeyBusy} on:click={() => saveTeamKey("")}>Clear</button>
            {/if}
        </div>
        <div class="share-copy-row">
            <input type="url" value={teamProgrammeBaseUrl} placeholder="https://myworship.jlycc.org (default)" aria-label="Team Dashboard URL" on:change={updateTeamBaseUrl} />
        </div>
        {#if !teamKeyEncAvailable}
            <div class="share-error">OS keychain encryption is unavailable on this PC; keys cannot be stored in plaintext.</div>
        {/if}
        {#if teamKeyNotice}
            <div class="share-sub">{teamKeyNotice}</div>
        {/if}
    </div>

    <div class="share-card">
        <div class="share-card-title">Musician Live Link</div>
        <div class="share-sub">Optional key override for Share to Band. Leave blank to use the Team Dashboard Read API key above (myworship.jlycc.org).</div>
        <div class="share-copy-row">
            <input type="password" autocomplete="off" bind:value={liveKeyInput} placeholder={hasLiveKey ? "Key saved securely — paste new key to replace" : "Device key"} aria-label="Musician live share device key" on:copy|preventDefault on:cut|preventDefault on:dragstart|preventDefault />
            <button type="button" class="share-btn" aria-label="Paste device key" on:click={() => pasteKey((text) => (liveKeyInput = text))}>Paste</button>
            <button type="button" class="share-btn primary" disabled={!liveKeyInput.trim()} on:click={() => saveLiveKey(liveKeyInput)}>Save key</button>
            {#if hasLiveKey}
                <button type="button" class="share-btn" on:click={() => saveLiveKey("")}>Clear</button>
            {/if}
        </div>
        {#if liveKeyNotice}
            <div class="share-sub">{liveKeyNotice}</div>
        {/if}
    </div>

    <div class="share-row header-row">
        <div>
            <div class="share-title">Presenter Share Server</div>
            <div class="share-sub">Localhost only ({host}:{port}) · Default OFF · Only token hashes are stored</div>
        </div>
        <button type="button" class="share-btn" class:primary={!running} class:danger={running} disabled={busy} on:click={toggleServer}>
            {running ? "Stop Server" : "Start Server"}
        </button>
    </div>

    {#if errorMsg}
        <div class="share-error">{errorMsg}</div>
    {/if}

    <div class="share-card">
        <div class="share-card-title">Web</div>
        <div class="share-sub">These presenter links are not served through myworship.jlycc.org: they come from a separate server that only listens on this computer. For a preacher on the web, open Views and turn on Web access for the Preacher view.</div>
    </div>

    <div class="share-card">
        <div class="share-card-title">Create Link (max 96 hours)</div>
        <div class="share-form">
            <label class="share-field">
                <span>Label</span>
                <input type="text" maxlength="120" bind:value={labelInput} placeholder="Preacher" />
            </label>
            <label class="share-field short">
                <span>Expires (h)</span>
                <input type="number" min="1" max="96" bind:value={expiryHours} />
            </label>
            <button type="button" class="share-btn primary" disabled={busy || !running} on:click={generateLink}>Generate Link</button>
        </div>

        {#if lastCreatedUrl}
            <div class="share-new">
                <div class="share-warn">Copy or scan now — the raw link is shown only once.</div>
                <div class="share-copy-row">
                    <input type="text" readonly value={lastCreatedUrl} />
                    <button type="button" class="share-btn" on:click={() => copyText(lastCreatedUrl, "url")}>
                        {copiedKey === "url" ? "Copied" : "Copy"}
                    </button>
                </div>
                {#if lastCreatedQr}
                    <div class="share-qr-wrap">
                        <img src={lastCreatedQr} alt="Presenter link QR code" class="share-qr" />
                    </div>
                {/if}
            </div>
        {/if}
    </div>

    <div class="share-card">
        <div class="share-card-title">Active Links ({shares.length})</div>
        {#if shares.length === 0}
            <div class="share-empty">No active presenter links.</div>
        {:else}
            <div class="share-list">
                {#each shares as s (s.id)}
                    <div class="share-item">
                        <div>
                            <div class="share-item-label">{s.label}</div>
                            <div class="share-item-meta">{s.remainingText}</div>
                        </div>
                        <button type="button" class="share-btn danger" disabled={busy} on:click={() => revoke(s.id)}>Revoke</button>
                    </div>
                {/each}
            </div>
        {/if}
    </div>

    <div class="share-card">
        <div class="share-card-title">Optional Tailscale Funnel (presenter port {funnel.port} only)</div>
        <div class="share-sub">Run manually in a terminal if the preacher is outside your local network.</div>
        <div class="share-cmd-list">
            <div class="share-copy-row">
                <code>{funnel.enableCmd}</code>
                <button type="button" class="share-btn" on:click={() => copyText(funnel.enableCmd, "enable")}>
                    {copiedKey === "enable" ? "Copied" : "Copy"}
                </button>
            </div>
            <div class="share-copy-row">
                <code>{funnel.disableCmd}</code>
                <button type="button" class="share-btn" on:click={() => copyText(funnel.disableCmd, "disable")}>
                    {copiedKey === "disable" ? "Copied" : "Copy"}
                </button>
            </div>
            <div class="share-copy-row">
                <code>{funnel.statusCmd}</code>
                <button type="button" class="share-btn" on:click={() => copyText(funnel.statusCmd, "status")}>
                    {copiedKey === "status" ? "Copied" : "Copy"}
                </button>
            </div>
        </div>
    </div>
</div>

<style>
    .share-panel {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 12px 14px;
        overflow-y: auto;
        font-size: 0.9em;
    }

    .share-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    }

    .header-row {
        padding-bottom: 8px;
        border-bottom: 1px solid var(--primary-lighter);
    }

    .share-title {
        font-weight: 700;
        font-size: 1.05em;
    }

    .share-sub {
        color: var(--text-muted, #94a3b8);
        font-size: 0.85em;
        margin-top: 2px;
    }

    .share-error {
        background: rgba(239, 68, 68, 0.16);
        border: 1px solid rgba(239, 68, 68, 0.55);
        color: #fecaca;
        padding: 8px 10px;
        border-radius: 6px;
        font-size: 0.85em;
    }

    .share-card {
        background: var(--primary-darker);
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
    }

    .share-card-title {
        font-weight: 600;
        font-size: 0.92em;
    }

    .share-form {
        display: flex;
        align-items: flex-end;
        gap: 8px;
        flex-wrap: wrap;
    }

    .share-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        flex: 1;
        min-width: 140px;
        font-size: 0.82em;
    }

    .share-field.short {
        flex: 0 0 92px;
        min-width: 92px;
    }

    .share-field input,
    .share-copy-row input {
        background: var(--primary-darkest);
        color: var(--text);
        border: 1px solid var(--primary-lighter);
        border-radius: 4px;
        padding: 5px 8px;
        font-size: 0.95em;
        width: 100%;
    }

    .share-btn {
        background: var(--primary-darkest);
        color: var(--text);
        border: 1px solid var(--primary-lighter);
        border-radius: 4px;
        padding: 6px 12px;
        cursor: pointer;
        font-size: 0.88em;
        font-weight: 600;
        white-space: nowrap;
    }
    .share-btn.primary {
        background: #2563eb;
        border-color: #2563eb;
        color: #fff;
    }
    .share-btn.danger {
        background: #7f1d1d;
        border-color: #b91c1c;
        color: #fee2e2;
    }
    .share-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }

    .share-new {
        border-top: 1px solid var(--primary-lighter);
        padding-top: 8px;
        display: flex;
        flex-direction: column;
        gap: 8px;
    }

    .share-warn {
        color: #fde68a;
        font-size: 0.82em;
    }

    .share-copy-row {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .share-copy-row code {
        flex: 1;
        background: var(--primary-darkest);
        border: 1px solid var(--primary-lighter);
        border-radius: 4px;
        padding: 5px 8px;
        font-size: 0.85em;
        overflow-x: auto;
    }

    .share-qr-wrap {
        display: flex;
        justify-content: flex-start;
    }

    .share-qr {
        width: 132px;
        height: 132px;
        border-radius: 6px;
        background: #fff;
        padding: 4px;
    }

    .share-empty {
        color: var(--text-muted, #94a3b8);
        font-size: 0.85em;
    }

    .share-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }

    .share-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        background: var(--primary-darkest);
        border: 1px solid var(--primary-lighter);
        border-radius: 4px;
        padding: 6px 10px;
    }

    .share-item-label {
        font-weight: 600;
    }

    .share-item-meta {
        font-size: 0.8em;
        color: var(--text-muted, #94a3b8);
    }

    .share-cmd-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
</style>
