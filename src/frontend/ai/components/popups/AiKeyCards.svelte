<!-- The four providers, free first. Used by Connect AI, the setup wizard and Settings. -->
<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import type { AiKeyStatus } from "../../../../types/ai/Ai"
    import AiKeyCard from "./AiKeyCard.svelte"

    export let status: AiKeyStatus
    export let busyOAuth = false
    export let externalMsg = ""
    export let showPaste = true
    export let oauthLabel = ""

    const dispatch = createEventDispatcher<{ connected: void; oauth: void }>()
</script>

<AiKeyCard providerId="openrouter" title="Free (OpenRouter, your own key)" tag="Free models, the next one is tried when one is busy" placeholder="Paste OpenRouter API key" inputAriaLabel="OpenRouter API key" connected={status.openrouter} {oauthLabel} {busyOAuth} {externalMsg} bind:showPaste on:oauth={() => dispatch("oauth")} on:connected={() => dispatch("connected")} />
<AiKeyCard providerId="google" title="Gemini (Google AI Studio)" tag="Optional · free tier or paid" placeholder="Paste Google AI Studio key" inputAriaLabel="Google AI Studio API key" connected={status.google} on:connected={() => dispatch("connected")} />
<AiKeyCard providerId="anthropic" title="Anthropic (Claude)" tag="Optional · paid API key" placeholder="Paste Anthropic API key (sk-ant-...)" inputAriaLabel="Anthropic Claude API key" connected={status.anthropic} paid on:connected={() => dispatch("connected")} />
<AiKeyCard providerId="openai" title="OpenAI (ChatGPT)" tag="Optional · paid API key" placeholder="Paste OpenAI API key (sk-...)" inputAriaLabel="OpenAI API key" connected={status.openai} paid on:connected={() => dispatch("connected")} />
