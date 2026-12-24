export const DEFAULT_QUICK_MESSAGES = ["Wrap up", "Repeat chorus", "Last chorus", "Slow down", "Mic check", "Two minutes left"]

export const AUTO_CLEAR_OPTIONS = [
    { value: "never", label: "Never", ms: 0 },
    { value: "30s", label: "30 seconds", ms: 30_000 },
    { value: "1m", label: "1 minute", ms: 60_000 },
    { value: "2m", label: "2 minutes", ms: 120_000 },
    { value: "5m", label: "5 minutes", ms: 300_000 }
]

export function autoClearMs(value: unknown): number {
    return AUTO_CLEAR_OPTIONS.find((o) => o.value === value)?.ms ?? 0
}

// one message per line in settings; blank lines dropped
export function parseQuickMessages(text: string): string[] {
    return text
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
}

// one pending clear; start() always replaces the previous timer, so a new message restarts the countdown
export function createAutoClear(onClear: () => void) {
    let timer: ReturnType<typeof setTimeout> | null = null
    const cancel = () => {
        if (timer) clearTimeout(timer)
        timer = null
    }
    const start = (ms: number) => {
        cancel()
        if (ms <= 0) return
        timer = setTimeout(() => {
            timer = null
            onClear()
        }, ms)
    }
    return { start, cancel }
}
