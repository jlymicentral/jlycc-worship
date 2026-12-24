// Local-only encryption material for on-disk protected media cache.
// No third-party API keys or client secrets are embedded.

export function getKey(type: string) {
    if (type === "enc_general") return decrypt("11010c5702562601061239102e21550b171b0e0d3b061647")
    if (type === "enc_salt") return decrypt("1600180f43171e07")
    return ""
}

const k = "pcof0erioa"
const decrypt = (v: string) => Array.from({ length: v.length / 2 }, (_, i) => String.fromCharCode(parseInt(v.substring(i * 2, i * 2 + 2), 16) ^ k.charCodeAt(i % k.length))).join("")
