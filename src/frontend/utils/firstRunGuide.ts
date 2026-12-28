// Skippable ~1-minute First-Run Guide state & bilingual (Taglish/English) steps.
import { writable } from "svelte/store"

export const FIRST_RUN_STORAGE_KEY = "mw.firstRunGuide.v1"

export interface FirstRunStep {
    id: string
    title: string
    subtitle: string
    body: string
    tip: string
}

export const FIRST_RUN_STEPS: FirstRunStep[] = [
    {
        id: "workspace",
        title: "Welcome to My Worship",
        subtitle: "Step 1 of 4 · ~15s",
        body: "Use the top switch to move between Service (songs, schedule, slides) and Live Sermon. Press Go Live (or L) anytime to send the selected slide to the screen.",
        tip: "Taglish tip: Service tab para sa lineup at kanta; pindutin ang Go Live (L) para ipakita sa projector."
    },
    {
        id: "bible",
        title: "Fast Bible & Songs (Offline Ready)",
        subtitle: "Step 2 of 4 · ~15s",
        body: "Five public-domain Bibles ship built in for offline use. Press Ctrl+B anywhere, type a verse like John 3:16 or a topic, and press Enter to show it live.",
        tip: "Taglish tip: Gumagana kahit walang internet. I-type lang ang verse o topic, tapos Enter."
    },
    {
        id: "live-sermon",
        title: "Live Sermon Listening (Taglish + English)",
        subtitle: "Step 3 of 4 · ~15s",
        body: "Open Live Sermon and click Start Listening (Ctrl+Shift+L). Heard verses appear with honest confidence — press 1–9 to present, and Space to return to the preacher slide.",
        tip: "Taglish tip: Unlimited offline listening (0 tokens). Ang hindi sigurado, hindi kailanman mag-a-auto-show."
    },
    {
        id: "safety",
        title: "Safe Booth Controls",
        subtitle: "Step 4 of 4 · ~15s",
        body: "Black (B) hides the screen, Clear (C) clears slides and overlays, and Fail-safe (F8) shows your backup logo. Single-key shortcuts never fire while you are typing.",
        tip: "Taglish tip: Pwede mo itong buksan ulit kahit kailan sa Help > 1-Min Quick Guide."
    }
]

export const firstRunGuideOpen = writable(false)

export function shouldShowFirstRunGuide(storage: Pick<Storage, "getItem"> | null | undefined, outputLive: boolean): boolean {
    if (outputLive) return false
    try {
        return storage?.getItem(FIRST_RUN_STORAGE_KEY) !== "done"
    } catch {
        return false
    }
}

export function markFirstRunGuideDone(storage: Pick<Storage, "setItem"> | null | undefined): void {
    try {
        storage?.setItem(FIRST_RUN_STORAGE_KEY, "done")
    } catch {
        // ignore storage errors
    }
}
