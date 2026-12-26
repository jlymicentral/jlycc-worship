import { writable } from "svelte/store"

export type FailureKind = "mic" | "ai_key" | "output_screen" | "web_remote"

export interface FailureReport {
    id: string
    kind: FailureKind
    title: string
    detail: string
    timestamp: number
}

export interface PaidHelpConsentState {
    hasPaidKey: boolean
    consentAsked: boolean
    consentGranted: boolean
    isOutputLive: boolean
    undoSnapshot: Record<string, unknown> | null
}

export const PAID_CONSENT_MESSAGE = "This uses your paid AI model and charges your account. Continue?"

/**
 * Pure consent + live-safety + undo controller for "Something failed" -> [Premium AI help].
 */
export function createPaidHelpController(initial: { hasPaidKey: boolean; isOutputLive: boolean }) {
    const state: PaidHelpConsentState = {
        hasPaidKey: initial.hasPaidKey,
        consentAsked: false,
        consentGranted: false,
        isOutputLive: initial.isOutputLive,
        undoSnapshot: null
    }

    return {
        getState: () => ({ ...state }),
        canShowPremiumButton: () => state.hasPaidKey,
        requestPremiumHelp: () => {
            if (!state.hasPaidKey) return { allowed: false, reason: "No paid API key is configured." }
            state.consentAsked = true
            return { allowed: false, needsConsent: true, message: PAID_CONSENT_MESSAGE }
        },
        grantConsent: () => {
            if (!state.hasPaidKey || !state.consentAsked) return false
            state.consentGranted = true
            return true
        },
        revokeConsent: () => {
            state.consentAsked = false
            state.consentGranted = false
        },
        canRunPaidModel: () => state.hasPaidKey && state.consentGranted,
        applySuggestedFix: (currentSettings: Record<string, unknown>, patch: Record<string, unknown>, explicitUserClick: boolean) => {
            if (state.isOutputLive && !explicitUserClick) {
                return { applied: false, reason: "Output is live; an explicit click is required to apply changes." }
            }
            state.undoSnapshot = { ...currentSettings }
            return { applied: true, nextSettings: { ...currentSettings, ...patch } }
        },
        undo: () => {
            if (!state.undoSnapshot) return null
            const restored = { ...state.undoSnapshot }
            state.undoSnapshot = null
            return restored
        }
    }
}

export const activeFailure = writable<FailureReport | null>(null)

export function reportFailure(kind: FailureKind, title: string, detail: string) {
    activeFailure.set({
        id: `${kind}-${Date.now()}`,
        kind,
        title,
        detail,
        timestamp: Date.now()
    })
}

export function clearFailure() {
    activeFailure.set(null)
}
