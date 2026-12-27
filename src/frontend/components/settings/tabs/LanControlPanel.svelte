<script lang="ts">
    import { onMount } from "svelte"
    import type { LanCommandPayload, LanControlStatus } from "../../../../electron/data/lanControl"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"

    let status: LanControlStatus = { enabled: true, localId: "", localName: "", pin: "", port: 0, peers: [] }
    let pinInputs: Record<string, string> = {}
    let bibleInputs: Record<string, string> = {}
    let songInputs: Record<string, string> = {}
    let feedback: Record<string, string> = {}

    async function refresh() {
        const res = await requestMain(Main.LAN_CONTROL_STATUS)
        if (res) status = res
    }

    onMount(() => {
        refresh()
        const timer = setInterval(refresh, 3000)
        return () => clearInterval(timer)
    })

    async function toggleEnabled() {
        const res = await requestMain(Main.LAN_CONTROL_TOGGLE, { enabled: !status.enabled })
        if (res) status = res
    }

    async function pair(peerId: string) {
        const pin = (pinInputs[peerId] || "").trim()
        if (!pin) return
        feedback = { ...feedback, [peerId]: "Pairing..." }
        const res = await requestMain(Main.LAN_CONTROL_PAIR, { peerId, pin })
        if (res?.ok) {
            pinInputs = { ...pinInputs, [peerId]: "" }
            feedback = { ...feedback, [peerId]: "Paired and remembered." }
            await refresh()
        } else {
            feedback = { ...feedback, [peerId]: res?.error || "Pairing failed." }
        }
    }

    async function sendCmd(peerId: string, cmd: LanCommandPayload) {
        const res = await requestMain(Main.LAN_CONTROL_SEND, { peerId, cmd })
        feedback = { ...feedback, [peerId]: res?.ok ? `Sent: ${cmd.action.replace("_", " ")}` : res?.error || "Failed." }
    }

    async function unpair(peerId: string) {
        await requestMain(Main.LAN_CONTROL_UNPAIR, { peerId })
        feedback = { ...feedback, [peerId]: "Unpaired." }
        await refresh()
    }
</script>

<section class="lan-panel" data-testid="lan-control-panel" aria-label="LAN PCs">
    <div class="lan-head">
        <div>
            <strong>LAN PCs (Auto-Detect)</strong>
            <div class="sub">Control another My Worship PC on the same network (slides, songs, Bible, black/clear).</div>
        </div>
        <button type="button" class="btn" class:on={status.enabled} on:click={toggleEnabled}>
            {status.enabled ? "Auto-detect: ON" : "Auto-detect: OFF"}
        </button>
    </div>

    {#if status.enabled}
        <div class="pin-bar">
            <span>This PC: <strong>{status.localName}</strong></span>
            <span>Pairing PIN: <code data-testid="lan-local-pin">{status.pin}</code></span>
        </div>

        {#if status.peers.length}
            <div class="peers">
                {#each status.peers as peer (peer.id)}
                    <div class="peer-card" data-testid="lan-peer-{peer.id}">
                        <div class="peer-head">
                            <div>
                                <strong>{peer.name}</strong>
                                <span class="sub"> · {peer.ip}:{peer.port}</span>
                            </div>
                            <span class="badge" class:ok={peer.paired}>{peer.paired ? "Paired" : "Discovered"}</span>
                        </div>

                        {#if !peer.paired}
                            <div class="row">
                                <input
                                    type="text"
                                    placeholder="6-digit PIN from target PC"
                                    maxlength="6"
                                    value={pinInputs[peer.id] || ""}
                                    on:input={(e) => (pinInputs = { ...pinInputs, [peer.id]: e.currentTarget.value })}
                                />
                                <button type="button" class="btn primary" on:click={() => pair(peer.id)}>Pair</button>
                            </div>
                        {:else}
                            <div class="row">
                                <button type="button" class="btn" on:click={() => sendCmd(peer.id, { action: "previous_slide" })}>◀ Prev</button>
                                <button type="button" class="btn primary" on:click={() => sendCmd(peer.id, { action: "next_slide" })}>Next ▶</button>
                                <button type="button" class="btn" on:click={() => sendCmd(peer.id, { action: "black" })}>Black</button>
                                <button type="button" class="btn" on:click={() => sendCmd(peer.id, { action: "clear" })}>Clear</button>
                                <button type="button" class="btn" on:click={() => unpair(peer.id)}>Unpair</button>
                            </div>
                            <div class="row">
                                <input
                                    type="text"
                                    placeholder="Bible ref (e.g. John 3:16)"
                                    value={bibleInputs[peer.id] || ""}
                                    on:input={(e) => (bibleInputs = { ...bibleInputs, [peer.id]: e.currentTarget.value })}
                                />
                                <button type="button" class="btn" on:click={() => bibleInputs[peer.id]?.trim() && sendCmd(peer.id, { action: "play_bible", reference: bibleInputs[peer.id].trim() })}>Show Verse</button>
                                <input
                                    type="text"
                                    placeholder="Song title"
                                    value={songInputs[peer.id] || ""}
                                    on:input={(e) => (songInputs = { ...songInputs, [peer.id]: e.currentTarget.value })}
                                />
                                <button type="button" class="btn" on:click={() => songInputs[peer.id]?.trim() && sendCmd(peer.id, { action: "play_song", query: songInputs[peer.id].trim() })}>Go Live Song</button>
                            </div>
                        {/if}

                        {#if feedback[peer.id]}<div class="sub">{feedback[peer.id]}</div>{/if}
                    </div>
                {/each}
            </div>
        {:else}
            <div class="sub">Listening on LAN… Open My Worship on another PC on the same network to see it here.</div>
        {/if}
    {:else}
        <div class="sub">LAN PC discovery and control are turned off.</div>
    {/if}
</section>

<style>
    .lan-panel {
        border: 1px solid var(--primary-lighter);
        border-radius: 8px;
        padding: 12px;
        margin-bottom: 14px;
        background: var(--primary-darker);
        display: flex;
        flex-direction: column;
        gap: 10px;
        font-size: 12.5px;
    }
    .lan-head, .peer-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
    }
    .pin-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 6px 10px;
        border-radius: 6px;
        background: var(--primary-darkest);
    }
    code { font-size: 14px; font-weight: 800; letter-spacing: 0.1em; color: #38bdf8; }
    .sub { font-size: 11.5px; opacity: 0.72; }
    .peers { display: flex; flex-direction: column; gap: 8px; }
    .peer-card {
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
        padding: 8px 10px;
        background: var(--primary);
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    input {
        flex: 1;
        min-width: 130px;
        height: 28px;
        padding: 0 8px;
        border-radius: 5px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary-darkest);
        color: var(--text);
        font-size: 12px;
    }
    .btn {
        height: 28px;
        padding: 0 10px;
        border-radius: 5px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary-lighter);
        color: var(--text);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
    }
    .btn.primary, .btn.on { background: var(--secondary); border-color: var(--secondary); color: #fff; }
    .badge { font-size: 10.5px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: var(--primary-darker); }
    .badge.ok { background: rgba(34, 197, 94, 0.18); color: #86efac; }
</style>
