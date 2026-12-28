// P1 #4: Follow-the-reading detector & verse auto-clear timer helper.
// Pure logic so it is unit-tested and never jumps to an unrelated book/chapter (0 wrong auto-shown).

const STOP = new Set(["the", "and", "of", "to", "in", "is", "it", "that", "for", "a", "an", "on", "as", "with", "be", "at", "by", "or", "from", "this", "are", "was", "were", "his", "her", "he", "she", "they", "we", "you", "i", "ng", "ang", "sa", "na", "at", "ay", "po"])

const tokenize = (s: string) =>
    String(s || "")
        .toLowerCase()
        .replace(/[’']/g, "")
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .split(/\s+/)
        .filter(Boolean)

// Returns true when recent spoken words clearly match the opening of the next verse (same book & chapter).
// Requires either >= 4 consecutive matching words OR >= 4 distinct content words covering >= 55% of the next verse's opening.
export function matchesNextVerseReading(spokenRecent: string, nextVerseText: string): boolean {
    const said = tokenize(spokenRecent)
    const target = tokenize(nextVerseText)
    if (said.length < 4 || target.length < 4) return false

    // 1) Check longest contiguous run of >= 4 words anywhere in the next verse's first 16 words
    const head = target.slice(0, 16)
    for (let i = 0; i <= said.length - 4; i++) {
        for (let j = 0; j <= head.length - 4; j++) {
            let k = 0
            while (i + k < said.length && j + k < head.length && said[i + k] === head[j + k]) k++
            if (k >= 4) return true
        }
    }

    // 2) Fallback: >= 4 distinct content words in the opening 12 content words (>= 55% overlap)
    const saidContent = new Set(said.filter((w) => w.length > 2 && !STOP.has(w)))
    const targetContent = [...new Set(target.filter((w) => w.length > 2 && !STOP.has(w)))].slice(0, 12)
    if (targetContent.length < 4) return false
    let hits = 0
    for (const w of targetContent) if (saidContent.has(w)) hits++
    return hits >= 4 && hits / targetContent.length >= 0.55
}

export function createVerseAutoClear() {
    let timer: ReturnType<typeof setTimeout> | null = null
    return {
        arm(delaySec: number, onExpire: () => void) {
            this.cancel()
            if (!Number.isFinite(delaySec) || delaySec <= 0) return
            timer = setTimeout(() => {
                timer = null
                onExpire()
            }, delaySec * 1000)
        },
        cancel() {
            if (timer) {
                clearTimeout(timer)
                timer = null
            }
        }
    }
}
