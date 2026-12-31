// "How to get an API key" (English only). Pages and limits checked against the providers' docs on 2026-12-30.
import type { AIProviderId } from "../../../../types/ai/Ai"

export interface KeyGuide {
    url: string
    steps: string[]
    note: string
}

const PASTE = "Copy the key, come back here, press Paste, then Test."

export const KEY_GUIDES: Record<AIProviderId, KeyGuide> = {
    openrouter: {
        url: "https://openrouter.ai/settings/keys",
        steps: ["Press the button below to open the OpenRouter keys page.", "Sign in, or make a free account.", "Press Create Key and give it any name.", PASTE],
        note: "Free: 20 requests a minute and 50 a day (1000 a day once you have bought 10 credits). Free model providers may keep or learn from what you send, so do not send private things."
    },
    google: {
        url: "https://aistudio.google.com/apikey",
        steps: ["Press the button below to open Google AI Studio.", "Sign in with your Google account and accept the terms.", "Press Create API key.", PASTE],
        note: "Has a free tier with daily limits. On the free tier Google may use and review what you send. Paid use needs billing turned on."
    },
    anthropic: {
        url: "https://platform.claude.com/keys/api-keys",
        steps: ["Press the button below to open the Claude Console.", "Sign in, or make an account. Add billing credit under Billing.", "Press Create key, give it a name, and confirm. The key is shown only once.", PASTE],
        note: "Paid: the company bills you for what you use. A claude.ai subscription does not include this."
    },
    openai: {
        url: "https://platform.openai.com/api-keys",
        steps: ["Press the button below to open the OpenAI API keys page.", "Sign in, verify your phone number, and add billing credit.", "Press Create new secret key. The key is shown only once.", PASTE],
        note: "Paid: the company bills you for what you use. A ChatGPT Plus subscription does not include this."
    }
}
