<script lang="ts">
    import { fade, fly } from "svelte/transition"
    import { special } from "../../stores"
    import { translateText } from "../../utils/language"
    import { chatOpen, chatToast, clearStageMessage, operatorChatMessages, respondToChatMessage, sendOutgoingChatMessage, sendQuickMessage, stageMessage, toggleChat } from "./chat"
    import { DEFAULT_QUICK_MESSAGES, parseQuickMessages } from "./quickMessageTimer"
    import Icon from "../helpers/Icon.svelte"
    import MaterialButton from "../inputs/MaterialButton.svelte"
    import Center from "../system/Center.svelte"
    import ChatView from "./ChatView.svelte"

    // true while the docked chat panel is on screen: it then replaces this floating one
    export let docked = false

    $: quickMessages = $special.quickMessages ? parseQuickMessages($special.quickMessages) : DEFAULT_QUICK_MESSAGES

    $: sharedMessages = $operatorChatMessages.map((msg) => ({
        id: msg.id,
        text: msg.text,
        isOutgoing: msg.direction === "outgoing",
        sender: msg.sender,
        timestamp: msg.timestamp,
        raw: msg
    }))
</script>

<svelte:window on:keydown|capture={(e) => {
    if (!$chatOpen || e.key !== "Escape") return
    e.preventDefault()
    e.stopImmediatePropagation()
    toggleChat()
}} />

<!-- The chat is opened from the toolbar button in Top.svelte. Incoming message pill under the toolbar: -->
    {#if !$chatOpen && $chatToast}
        <div class="chat-toast" transition:fly={{ y: -20, duration: 200 }} on:click={toggleChat} role="button" tabindex="0" on:keydown={(e) => e.key === "Enter" && toggleChat()}>
            <div class="toast-content">
                <div class="toast-body">
                    <span class="sender">{$chatToast.sender}:</span>
                    <span class="toast-text">{$chatToast.text}</span>
                </div>
                {#if $chatToast.options?.length && !$chatToast.response}
                    <div class="toast-options" on:click|stopPropagation role="presentation">
                        {#each $chatToast.options as opt}
                            <MaterialButton variant="outlined" style="padding: 4px 12px;border-radius: 999px;" on:click={() => $chatToast && respondToChatMessage($chatToast.id, opt)}>
                                {opt}
                            </MaterialButton>
                        {/each}
                    </div>
                {/if}
            </div>
        </div>
    {/if}

    <!-- never over the dock: it would hide the Team and AI tabs -->
    {#if $chatOpen && !docked}
    <div class="chat-widget is-open">
            <div class="modal-view" transition:fade={{ duration: 100 }}>
                <div class="card-header">
                    <div class="header-title">
                        <Icon id="message" size={1} white />
                        <span>{translateText("chat.chat")}</span>
                        <!-- {#if $chatMessages.length}<span class="count">{$chatMessages.length}</span>{/if} -->
                    </div>

                    <div class="header-actions">
                        <MaterialButton class="popup-close" icon="close" iconSize={1.2} title="actions.close [Esc]" style="padding: 8px;" on:click={toggleChat} />
                    </div>
                </div>

                <div class="quick-row">
                    {#each quickMessages as text}
                        <MaterialButton variant="outlined" style="padding: 3px 10px;border-radius: 999px;" on:click={() => sendQuickMessage(text)}>{text}</MaterialButton>
                    {/each}
                </div>
                {#if $stageMessage}
                    <button class="quick-live" on:click={clearStageMessage} data-title="Clear the message on the stage screens">
                        <span class="dot" /> Live on stage - clear
                    </button>
                {/if}

                <ChatView messages={sharedMessages} autoFocus on:send={(e) => sendOutgoingChatMessage(e.detail)}>
                    <Center slot="empty" faded>
                        <!-- <p class="empty-text">No messages yet.</p> -->
                    </Center>

                    <svelte:fragment slot="message-extra" let:msg>
                        {#if msg.raw?.options?.length}
                            <div class="options-row">
                                {#each msg.raw.options as opt}
                                    {@const isSelected = msg.raw.response?.value === opt}
                                    <MaterialButton variant={isSelected ? "contained" : "outlined"} isActive={isSelected} disabled={!!msg.raw.response && !isSelected} style="padding: 5px 12px;pointer-events: {msg.raw.response ? 'none' : 'auto'};" on:click={() => respondToChatMessage(msg.id, opt)}>
                                        {opt}
                                    </MaterialButton>
                                {/each}
                            </div>
                        {/if}
                    </svelte:fragment>
                </ChatView>
            </div>
    </div>
    {/if}

<style>
    .chat-widget {
        position: fixed;
        z-index: 5000;
        background-color: var(--primary-darker);
        border: 1px solid var(--primary-lighter);
        box-shadow: 0 8px 28px rgb(0 0 0 / 0.45);
        overflow: hidden;
        transition:
            top 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            left 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            right 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            bottom 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            width 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            height 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            border-radius 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            transform 0.4s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .chat-widget.is-open {
        top: 56px;
        right: 12px;
        width: 360px;
        height: 460px;
        max-width: 90vw;
        max-height: 75vh;
        border-radius: 16px;
        transform: translate(0, 0);
    }

    .chat-toast {
        position: fixed;
        top: 56px;
        right: 12px;
        z-index: 4998;
        max-width: 60vw;
        background-color: var(--primary-darker);
        color: var(--text);
        border: 1.5px solid var(--secondary);
        border-radius: 50px;
        cursor: pointer;
        filter: drop-shadow(0 8px 25px rgba(0, 0, 0, 0.5));
    }

    .toast-content {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        
    }

    .toast-body {
        display: flex;
        align-items: center;
        gap: 6px;
        overflow: hidden;
    }

    .toast-text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .toast-options {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
    }

    .modal-view {
        display: flex;
        flex-direction: column;
        height: 100%;
    }

    .card-header {
        padding: 5px 10px 5px 15px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-bottom: 1px solid var(--primary-lighter);
        background-color: var(--primary-darkest);
    }

    .header-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 600;
        font-size: 0.95em;
    }

    /* .count {
        font-size: 0.78em;
        opacity: 0.7;
        background-color: var(--primary);
        padding: 1px 6px;
        border-radius: 999px;
    } */

    .header-actions {
        display: flex;
        align-items: center;
        gap: 2px;
    }

    .sender {
        font-weight: 600;
    }

    .options-row {
        display: flex;
        flex-wrap: wrap;
        gap: 3px;
        margin-top: 5px;
    }

    .quick-row {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        padding: 6px 8px;
        border-bottom: 1px solid var(--primary-lighter);
    }
    .quick-live {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border: none;
        background-color: #4a1313;
        color: #ffd6d6;
        font-size: 0.85em;
        cursor: pointer;
    }
    .dot {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background-color: #ff3b3b;
    }
</style>
