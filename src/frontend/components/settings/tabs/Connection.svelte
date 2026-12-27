<script lang="ts">
    import { onMount } from "svelte"
    import qrcode from "qrcode-generator"
    import { buildSkillMarkdown } from "../../../../../mcp/skill.mjs"
    import { DEFAULT_BIBLES_URL } from "../../../../types/BibleCatalog"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../../IPC/main"
    import type { AiApp } from "../../../../types/AiApp"
    import type { AiCliStatus } from "../../../../electron/aiCliLogic"
    import { restartServers } from "../../../utils/restartServers"
    import { connectAiCli, disconnectAiCli, generateApiPassword } from "../../../utils/aiCli"
    import { activePopup, activeTriggerFunction, connections, disabledServers, obsData, outputs, popupData, ports, serverData, special } from "../../../stores"
    import Icon from "../../helpers/Icon.svelte"
    import { checkWindowCapture } from "../../helpers/output"
    import InputRow from "../../input/InputRow.svelte"
    import Title from "../../input/Title.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialDropdown from "../../inputs/MaterialDropdown.svelte"
    import MaterialNumberInput from "../../inputs/MaterialNumberInput.svelte"
    import MaterialTextInput from "../../inputs/MaterialTextInput.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import Tip from "../../main/Tip.svelte"
    import { LAN_CONTROL_FEATURE_ENABLED } from "../../../../types/featureFlags"
    import LanControlPanel from "./LanControlPanel.svelte"

    let ip = "localhost"
    let localIps: string[] = []
    let ipsLoaded = false

    onMount(async () => {
        localIps = ((await requestMain(Main.IP)) || []).filter((a: string) => a !== "localhost")
        ip = localIps[0] || "localhost"
        ipsLoaded = true
    })

    let aiCli: AiCliStatus = { found: false }
    const loadAiCli = async () => (aiCli = (await requestMain(Main.AI_CLI_STATUS)) || { found: false })
    onMount(loadAiCli)

    // AI apps on the API: who is connected, who controls the screens
    let aiApps: AiApp[] = []
    const loadAiApps = async (change?: { name: string; enabled?: boolean; control?: boolean }) => (aiApps = (await requestMain(Main.AI_APPS, change)) || [])
    onMount(() => {
        loadAiApps()
        const timer = setInterval(() => loadAiApps(), 3000)
        return () => clearInterval(timer)
    })

    // WIP reset in popups
    // function reset() {
    //     ports.set({ remote: 5510, stage: 5511 })
    //     maxConnections.set(10)
    //     disabledServers.set({})
    //     serverData.set({ remote: { password: randomNumber(1000, 9999).toString() } })
    // }
    // const randomNumber = (from: number, to: number): number => Math.floor(Math.random() * (to - from)) + from

    function toggleServer(e: any, id: string) {
        let value = e.detail

        disabledServers.update((a) => {
            a[id] = !value
            return a
        })

        if (value) {
            popupData.set({ ip, id })
            activePopup.set("connect")
        }

        if (id === "output_stream") {
            if ($serverData?.output_stream?.outputId && !$outputs[$serverData.output_stream.outputId]) {
                serverData.update((a) => {
                    delete a.output_stream.outputId
                    return a
                })
            }

            if (value) checkWindowCapture()
        }
    }

    function getApiConfig() {
        const wsPort = Number($ports.companion) || 5505
        const restPort = wsPort + 1
        const allowLan = $serverData?.companion?.allowLan === true
        const host = allowLan && ip && ip !== "localhost" ? ip : "127.0.0.1"
        const password = String($serverData?.companion?.password || "").trim()
        return { wsPort, restPort, allowLan, host, baseUrl: `http://${host}:${restPort}`, password }
    }

    let showApiKey = false
    let apiStatus = ""
    let mcpScriptPath = ""

    async function ensureMcpPath(): Promise<string> {
        if (!mcpScriptPath) {
            try {
                mcpScriptPath = (await requestMain(Main.MCP_PATH)) || "mcp/my-worship-mcp.mjs"
            } catch {
                mcpScriptPath = "mcp/my-worship-mcp.mjs"
            }
        }
        return mcpScriptPath
    }

    function triggerJsonDownload(filename: string, data: unknown) {
        const blob = new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" })
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = filename
        a.click()
        URL.revokeObjectURL(url)
    }

    function applyCompanionUpdate(patch: Record<string, any>, restartIfEnabled = true) {
        serverData.update((a) => {
            if (!a.companion) a.companion = {}
            a.companion = { ...a.companion, ...patch }
            return a
        })
        sendMain(Main.SERVER_DATA, $serverData)

        const cfg = getApiConfig()
        if (restartIfEnabled && $serverData?.companion?.enabled) {
            if (cfg.allowLan && !cfg.password) {
                apiStatus = "Password required for LAN access."
                return
            }
            sendMain(Main.WEBSOCKET_START, { port: cfg.wsPort, password: cfg.password, allowLan: cfg.allowLan })
        }
    }

    function toggleCompanion(e: any) {
        let value = e.detail
        const existingPwd = String($serverData?.companion?.password || "").trim()
        const password = value && !existingPwd ? generateApiPassword() : existingPwd

        applyCompanionUpdate({ enabled: value, password }, false)

        if (value) {
            const cfg = getApiConfig()
            sendMain(Main.WEBSOCKET_START, { port: cfg.wsPort, password, allowLan: cfg.allowLan })
            apiStatus = `API running on ${cfg.baseUrl}`
        } else {
            sendMain(Main.WEBSOCKET_STOP)
            apiStatus = "API stopped."
        }
    }

    function toggleAllowLan(e: any) {
        const allowLan = e.detail === true
        const existingPwd = String($serverData?.companion?.password || "").trim()
        if (allowLan && !existingPwd) {
            const password = generateApiPassword()
            applyCompanionUpdate({ allowLan: true, password })
            apiStatus = "LAN enabled with auto-generated password."
            return
        }
        applyCompanionUpdate({ allowLan })
        apiStatus = allowLan ? "Bound to 0.0.0.0 (LAN enabled)." : "Bound to 127.0.0.1 (local only)."
    }

    async function loadOpenApiSpec() {
        const cfg = getApiConfig()
        let res = await fetch(`${cfg.baseUrl}/openapi.json`).catch(() => null)
        if (!res || !res.ok) res = await fetch("./openapi.json")
        return res.json()
    }

    async function downloadOpenApiJson() {
        try {
            const spec = await loadOpenApiSpec()
            triggerJsonDownload("my-worship-openapi.json", spec)
            apiStatus = "Downloaded my-worship-openapi.json"
        } catch {
            apiStatus = "Could not load openapi.json"
        }
    }

    async function buildMcpConfig() {
        const cfg = getApiConfig()
        const scriptPath = await ensureMcpPath()
        return {
            mcpServers: {
                "my-worship": {
                    command: "node",
                    args: [scriptPath],
                    env: {
                        MYWORSHIP_URL: cfg.baseUrl,
                        MYWORSHIP_KEY: cfg.password
                    }
                }
            }
        }
    }

    async function downloadMcpConfigJson() {
        triggerJsonDownload("my-worship-mcp.json", await buildMcpConfig())
        apiStatus = "Downloaded my-worship-mcp.json"
    }

    async function downloadAiPack() {
        try {
            const pack = {
                ...(await buildMcpConfig()),
                skill: buildSkillMarkdown(await loadOpenApiSpec()),
                notes: ["Needs Node.js 18 or newer on this computer.", "Turn on the API in My Worship (Settings > Connection) before you use it.", "MYWORSHIP_KEY is a secret. Do not share this file or put it in a repository."]
            }
            triggerJsonDownload("my-worship-ai-pack.json", pack)
            apiStatus = "Downloaded my-worship-ai-pack.json"
        } catch {
            apiStatus = "Could not build the AI setup pack."
        }
    }

    async function copyCurlExample() {
        const cfg = getApiConfig()
        const authHeader = cfg.password ? ` -H "Authorization: Bearer ${cfg.password}"` : ""
        const cmd = `curl -X POST "${cfg.baseUrl}/" -H "Content-Type: application/json"${authHeader} -d '{"action":"next_slide"}'`
        try {
            await navigator.clipboard.writeText(cmd)
            apiStatus = "Copied curl example."
        } catch {
            apiStatus = "Clipboard unavailable."
        }
    }

    async function testApiConnection() {
        const cfg = getApiConfig()
        try {
            const headers: Record<string, string> = { "Content-Type": "application/json" }
            if (cfg.password) headers.Authorization = `Bearer ${cfg.password}`
            const res = await fetch(`${cfg.baseUrl}/`, {
                method: "POST",
                headers,
                body: JSON.stringify({ action: "get_cleared" })
            })
            apiStatus = res.ok || res.status === 204 ? `Connected (HTTP ${res.status})` : `Auth/Error (HTTP ${res.status})`
        } catch {
            apiStatus = "Connection failed. Is the API enabled?"
        }
    }

    // restart servers on toggle on/off
    let initial = true
    $: {
        $disabledServers
        if (initial) initial = false
        else restartServers()
    }

    $: if ($activeTriggerFunction.includes("open_connection_") && ip !== "localhost") openConnection()
    function openConnection() {
        const id = $activeTriggerFunction.slice(16)
        popupData.set({ ip, id })
        activePopup.set("connect")
        activeTriggerFunction.set("")
    }

    const servers = [
        { id: "remote", name: "Remote", icon: "connection", enabledByDefault: true },
        { id: "stage", name: "Stage", icon: "stage", enabledByDefault: true },
        { id: "controller", name: "Control", icon: "connection", enabledByDefault: false },
        { id: "output_stream", name: "Output", icon: "stage", enabledByDefault: false },
        // Bitfocus Companion (WebSocket/REST)
        { id: "companion", name: "API", icon: "companion", enabledByDefault: false }
    ]
    // Camera
    // Answer / Guess / Poll

    // OBS Controller

    let obsWasDisabled = !$obsData.enabled

    let obsIP = $obsData.ip || "localhost"
    let obsPort = $obsData.port || 4455
    $: if (obsIP || obsPort) obsData.update((d) => ({ ...d, ip: obsIP, port: obsPort }))

    // only saved when it is not the default, so a later default still applies
    function updateBiblesUrl(value: string) {
        const url = value.trim()
        special.update((a) => {
            if (!url || url === DEFAULT_BIBLES_URL) delete a.biblesUrl
            else a.biblesUrl = url
            return a
        })
    }

    // QR Phone Pairing (Remote / Stage)
    let qrCopyStatus = ""
    function makeQrDataUrl(text: string): string {
        if (!text) return ""
        const qr = qrcode(0, "M")
        qr.addData(text)
        qr.make()
        return qr.createDataURL(4, 4)
    }
    $: remoteUrl = `http://${ip || "127.0.0.1"}:${Number($ports.remote) || 5510}`
    $: stageUrl = `http://${ip || "127.0.0.1"}:${Number($ports.stage) || 5511}`
    // a localhost QR can never work on a phone
    $: remoteQr = ip === "localhost" ? "" : makeQrDataUrl(remoteUrl)
    $: stageQr = ip === "localhost" ? "" : makeQrDataUrl(stageUrl)
    async function copyPairingUrl(url: string, label: string) {
        try {
            await navigator.clipboard.writeText(url)
            qrCopyStatus = `Copied ${label} URL.`
        } catch {
            qrCopyStatus = "Clipboard unavailable."
        }
    }
</script>

{#if LAN_CONTROL_FEATURE_ENABLED}
    <LanControlPanel />
{/if}

{#each servers as server}
    {@const disabled = server.id === "companion" ? $serverData?.companion?.enabled !== true : server.enabledByDefault ? $disabledServers[server.id] === true : $disabledServers[server.id] !== false}
    {@const connections = Object.keys($connections[server.id.toUpperCase()] || {})?.length || 0}

    <InputRow>
        <MaterialButton
            style="flex: 1;justify-content: space-between;"
            {disabled}
            on:click={() => {
                popupData.set({ ip, id: server.id })
                activePopup.set("connect")
            }}
        >
            <span style="display: flex;align-items: center;justify-content: center;gap: 15px;">
                <Icon id={server.icon} size={1.1} />

                {server.name}

                {#if server.id === "companion"}
                    <span style="opacity: 0.5;font-size: 0.7em;margin-left: 5px;">WebSocket/REST/OSC/Companion</span>
                {/if}
                {#if connections}
                    <span style="opacity: 0.5;font-size: 0.7em;margin-left: 5px;">{connections}</span>
                {/if}
            </span>

            {#if server.id === "output_stream" && $serverData.output_stream?.sendAudio}
                <span style="border: none;display: flex;align-items: center;justify-content: end;">
                    <Icon id="volume" />
                </span>
            {/if}
        </MaterialButton>

        {#if server.id === "companion"}
            <MaterialToggleSwitch label="" title={server.name} checked={$serverData?.companion?.enabled === true} on:change={toggleCompanion} />
        {:else}
            <MaterialToggleSwitch label="" title={server.name} checked={server.enabledByDefault ? $disabledServers[server.id] !== true : $disabledServers[server.id] === false} on:change={(e) => toggleServer(e, server.id)} />
        {/if}
    </InputRow>

    {#if server.id === "companion"}
        <div style="margin: 6px 0 12px 12px;padding: 10px 12px;border-left: 2px solid var(--primary-lighter);display: flex;flex-direction: column;gap: 8px;">
            <div style="display: flex;gap: 8px;align-items: center;flex-wrap: wrap;">
                <MaterialNumberInput
                    label="WS Port (REST = +1)"
                    value={Number($ports.companion) || 5505}
                    defaultValue={5505}
                    min={1024}
                    max={65534}
                    on:change={(e) => {
                        const port = Number(e.detail) || 5505
                        ports.update((p) => ({ ...p, companion: port }))
                        if ($serverData?.companion?.enabled) applyCompanionUpdate({})
                    }}
                />
                <span style="font-size: 0.78em;opacity: 0.7;">
                    REST: http://{$serverData?.companion?.allowLan ? ip : "127.0.0.1"}:{(Number($ports.companion) || 5505) + 1}
                </span>
            </div>

            <div style="display: flex;gap: 6px;align-items: center;">
                <input type={showApiKey ? "text" : "password"} value={$serverData?.companion?.password || ""} placeholder="API password (auto-generated on enable)" on:change={(e) => applyCompanionUpdate({ password: e.currentTarget.value.trim() })} style="flex: 1;padding: 6px 8px;background: var(--primary-darker);color: var(--text);border: 1px solid var(--primary-lighter);border-radius: 4px;font-size: 0.85em;" />
                <MaterialButton variant="outlined" on:click={() => (showApiKey = !showApiKey)}>
                    {showApiKey ? "Hide" : "Show"}
                </MaterialButton>
                <MaterialButton
                    variant="outlined"
                    on:click={async () => {
                        const pwd = $serverData?.companion?.password || ""
                        if (!pwd) return
                        try {
                            await navigator.clipboard.writeText(pwd)
                            apiStatus = "Copied API key."
                        } catch {
                            apiStatus = "Clipboard unavailable."
                        }
                    }}
                >
                    Copy
                </MaterialButton>
            </div>

            <MaterialToggleSwitch label="Allow LAN (bind 0.0.0.0)" checked={$serverData?.companion?.allowLan === true} defaultValue={false} on:change={toggleAllowLan} />
            {#if $serverData?.companion?.allowLan}
                <Tip type="warning" value="Warning: LAN access exposes the API on your local network. Password required." />
            {/if}

            <div style="display: flex;gap: 6px;flex-wrap: wrap;">
                <MaterialButton variant="outlined" on:click={downloadOpenApiJson}>Download OpenAPI JSON</MaterialButton>
                <MaterialButton variant="outlined" on:click={downloadMcpConfigJson}>Download MCP config JSON</MaterialButton>
                <MaterialButton variant="outlined" on:click={downloadAiPack}>Download AI setup pack</MaterialButton>
                <MaterialButton variant="outlined" on:click={copyCurlExample}>Copy curl example</MaterialButton>
                <MaterialButton variant="outlined" on:click={testApiConnection}>Test connection</MaterialButton>
            </div>

            {#if apiStatus}
                <div style="font-size: 0.78em;opacity: 0.8;">{apiStatus}</div>
            {/if}
        </div>
    {/if}
{/each}

{#if aiCli.found || aiCli.answer === "connected"}
    <Title label="Claude Code" icon="connection" />
    <div style="display: flex;gap: 6px;flex-wrap: wrap;align-items: center;margin: 4px 0 12px;">
        <MaterialButton variant="outlined" on:click={() => connectAiCli().then(loadAiCli)}>{aiCli.answer === "connected" ? "Reconnect" : "Connect"}</MaterialButton>
        {#if aiCli.answer === "connected"}
            <MaterialButton variant="outlined" on:click={() => disconnectAiCli().then(loadAiCli)}>Disconnect</MaterialButton>
            <span style="font-size: 0.78em;opacity: 0.7;">Connected. Reconnect after you change the key or port.</span>
        {/if}
    </div>
{/if}

{#if aiApps.length}
    <Title label="AI apps" icon="connection" />
    <div style="display: flex;flex-direction: column;gap: 6px;margin: 4px 0 12px;">
        {#each aiApps as ai (ai.name)}
            <div style="display: flex;gap: 10px;flex-wrap: wrap;align-items: center;">
                <span style="min-width: 160px;font-weight: 600;">{ai.name}</span>
                <span style="font-size: 0.78em;opacity: 0.7;min-width: 90px;">{!ai.enabled ? "Off" : ai.control ? "Live control" : "Setup only"}</span>
                <MaterialButton variant="outlined" on:click={() => loadAiApps({ name: ai.name, enabled: !ai.enabled })}>{ai.enabled ? "Turn off" : "Turn on"}</MaterialButton>
                {#if ai.enabled}
                    <MaterialButton variant="outlined" on:click={() => loadAiApps({ name: ai.name, control: !ai.control })}>{ai.control ? "Take live control away" : "Give live control"}</MaterialButton>
                {/if}
            </div>
        {/each}
        <span style="font-size: 0.78em;opacity: 0.7;">Only one AI app can change the screens. Your own buttons always work.</span>
    </div>
{/if}

<!-- OBS Studio Controller -->
<Title label="OBS Studio" icon="record" />

<InputRow arrow={$obsData.enabled}>
    <MaterialToggleSwitch
        label="OBS Studio Controller"
        style="width: 100%;"
        checked={$obsData.enabled}
        defaultValue={false}
        on:change={(e) => {
            if (!e.detail) obsWasDisabled = true
            obsData.update((a) => ({ ...a, enabled: e.detail }))
        }}
    />

    <div slot="menu">
        <MaterialTextInput label="IP" value={obsIP} defaultValue="localhost" placeholder="localhost" on:change={(e) => (obsIP = e.detail)} />
        <MaterialNumberInput label="settings.port" value={obsPort} defaultValue={4455} placeholder="4455" on:change={(e) => (obsPort = e.detail)} />
    </div>
</InputRow>

{#if $obsData.enabled && obsWasDisabled}
    <Tip value="edit.position: guide_title.drawer > tabs.functions > OBS Studio" top={15} />
{/if}

<!-- Online Bibles -->
<Title label="Online Bibles" icon="scripture" />
<MaterialTextInput label="Bible catalog address" value={$special.biblesUrl || DEFAULT_BIBLES_URL} defaultValue={DEFAULT_BIBLES_URL} placeholder={DEFAULT_BIBLES_URL} on:change={(e) => updateBiblesUrl(e.detail)} />

<!-- Phone Pairing (QR) -->
<Title label="Phone Pairing (QR)" icon="connection" />
{#if localIps.length > 1}
    <MaterialDropdown label="Network address" options={localIps.map((a) => ({ value: a, label: a }))} value={ip} on:change={(e) => (ip = e.detail)} />
{:else if ipsLoaded && !localIps.length}
    <Tip type="warning" value="No network found. Connect this computer to Wi-Fi or a network, then reopen this page." />
{/if}
<div style="display: flex;gap: 14px;flex-wrap: wrap;margin: 8px 0;">
    {#each [{ label: "Remote", url: remoteUrl, qr: remoteQr }, { label: "Stage", url: stageUrl, qr: stageQr }] as item}
        <div style="display: flex;flex-direction: column;align-items: center;gap: 6px;padding: 10px;background: var(--primary-darker);border: 1px solid var(--primary-lighter);border-radius: 4px;min-width: 170px;">
            <strong style="font-size: 0.85em;">{item.label}</strong>
            {#if item.qr}
                <img src={item.qr} alt="{item.label} QR code" width="128" height="128" style="background: #fff;padding: 4px;border-radius: 3px;" />
            {/if}
            <code style="font-size: 0.72em;opacity: 0.85;word-break: break-all;">{item.url}</code>
            <MaterialButton variant="outlined" on:click={() => copyPairingUrl(item.url, item.label)}>Copy {item.label} URL</MaterialButton>
            <MaterialButton
                variant="outlined"
                on:click={() => {
                    popupData.set({ ip, id: item.label.toLowerCase() })
                    activePopup.set("connect")
                }}
            >
                {item.label} on the web
            </MaterialButton>
        </div>
    {/each}
</div>
<Tip type="info" value="Same Wi-Fi, phone hotspot, or Tailscale IP works offline." />
{#if qrCopyStatus}
    <div style="font-size: 0.78em;opacity: 0.8;margin-top: 4px;">{qrCopyStatus}</div>
{/if}
