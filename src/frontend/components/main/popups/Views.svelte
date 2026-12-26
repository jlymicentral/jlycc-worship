<script lang="ts">
    import qrcode from "qrcode-generator"
    import { onMount } from "svelte"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { disabledServers, os, ports, serverData, special } from "../../../stores"
    import { handOver, preacherHeld, revoke, setPin } from "../../../utils/preacher"
    import { restartServers } from "../../../utils/restartServers"
    import { viewCards } from "../../../utils/views"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import WebLink from "./WebLink.svelte"

    let ip = ""
    onMount(async () => {
        ip = ((await requestMain(Main.IP)) || []).find((a: string) => a !== "localhost") || "localhost"
    })

    $: host = $special.connectionHostname ? `${$os.name.toLowerCase()}${$os.platform === "win32" ? ".local" : ""}` : ip
    $: cards = viewCards(host, { disabled: $disabledServers, data: $serverData, ports: $ports })

    function qrImage(url: string) {
        const qr = qrcode(0, "M")
        qr.addData(url)
        qr.make()
        return qr.createDataURL(5, 8)
    }

    function toggle(id: string, on: boolean) {
        disabledServers.update((a) => ({ ...a, [id]: !on }))
        restartServers()
    }
</script>

<div class="cards">
    {#each cards as card (card.id)}
        <section aria-label={card.name}>
            <h3>{card.name}</h3>
            <p>{card.help}</p>
            <h4>Local network (works without internet)</h4>
            <MaterialToggleSwitch label={card.on ? "On" : "Off"} checked={card.on} on:change={(e) => toggle(card.id, e.detail)} />

            {#if !card.on}
                <div class="qr off">Turn on to show the code</div>
            {:else if host === "localhost"}
                <div class="qr off">No network. Connect this computer to Wi-Fi.</div>
            {:else if host}
                <img class="qr" src={qrImage(card.url)} alt="QR code for {card.url}" />
                <p class="url">{card.url}</p>
            {/if}

            <p><b>{card.password}</b></p>
            {#if card.warning}<p class="warning">{card.warning}</p>{/if}
            <WebLink id={card.id === "controller" ? "controller" : "remote"} />

            {#if card.id === "controller"}
                <p role="status">{$preacherHeld ? `Preacher can move: ${$preacherHeld.name}` : "Preacher cannot move anything."}</p>
                <MaterialButton variant="outlined" on:click={handOver}>Hand over what is live</MaterialButton>
                <MaterialButton variant="outlined" disabled={!$preacherHeld} on:click={revoke}>Revoke control</MaterialButton>
                <MaterialButton variant="outlined" on:click={() => setPin()}>New PIN (signs tablets out)</MaterialButton>
            {/if}
        </section>
    {/each}
</div>

<style>
    .cards {
        display: flex;
        flex-wrap: wrap;
        gap: 14px;
    }
    section {
        flex: 1;
        min-width: 240px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 14px;
        border: 1px solid var(--primary-lighter);
        border-radius: 8px;
        text-align: center;
    }
    p {
        white-space: normal;
    }
    .qr {
        width: 200px;
        height: 200px;
        align-self: center;
    }
    .off {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        border: 1px dashed var(--primary-lighter);
        opacity: 0.6;
        white-space: normal;
    }
    .url {
        user-select: text;
        font-weight: bold;
        color: var(--secondary);
    }
    .warning {
        color: #ffb4a9;
    }
</style>
