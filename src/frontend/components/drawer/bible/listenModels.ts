// Offline whisper.cpp model catalog with SHA-256 checksums and size warnings.

export interface WhisperModelSpec {
    id: "tiny" | "base" | "small"
    label: string
    sizeMb: number
    sizeWarning: string
    url: string
    sha256: string
}

export const WHISPER_MODELS: WhisperModelSpec[] = [
    {
        id: "tiny",
        label: "Whisper Tiny (fastest, lower accuracy)",
        sizeMb: 75,
        sizeWarning: "Downloads ~75 MB. Best for low-CPU laptops.",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin",
        sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21"
    },
    {
        id: "base",
        label: "Whisper Base (balanced, recommended)",
        sizeMb: 142,
        sizeWarning: "Downloads ~142 MB. Good balance for English + Taglish.",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
        sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe"
    },
    {
        id: "small",
        label: "Whisper Small (higher accuracy, slower CPU)",
        sizeMb: 466,
        sizeWarning: "Downloads ~466 MB. May increase CPU usage during live output.",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
        sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b"
    }
]

export function validateModelUrl(rawUrl: string): { ok: boolean; error?: string } {
    try {
        const parsed = new URL(rawUrl)
        if (parsed.protocol !== "https:") return { ok: false, error: "Model download URL must use HTTPS." }
        return { ok: true }
    } catch {
        return { ok: false, error: "Invalid model download URL." }
    }
}
