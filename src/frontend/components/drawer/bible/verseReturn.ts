// Preaching over a slide: a heard verse goes live and HOLDS (no auto-return timer).
// Operator click or Space triggers return to the saved preacher slide; a newer heard verse replaces the verse while keeping the same slide.

export function createVerseReturn<T>() {
    let pending: { target: T; shown: string; back: (target: T, shown: string) => void } | null = null

    const cancel = () => {
        pending = null
    }

    return {
        cancel,
        // `shown` identifies the verse on screen now; never auto-returns on a timer
        arm(target: T, shown: string, _verseText: string, _read: boolean, back: (target: T, shown: string) => void) {
            pending = { target, shown, back }
        },
        current: () => pending,
        // Manual return triggered by operator click or Space
        trigger(): boolean {
            const due = pending
            if (!due) return false
            pending = null
            due.back(due.target, due.shown)
            return true
        },
        // Kept for callers that stream transcript fragments; verse holds until operator returns or a newer verse arrives
        hear(_fragment: string, _glue = false) {}
    }
}
