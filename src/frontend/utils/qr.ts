import qrcode from "qrcode-generator"

export function makeQrDataUrl(text: string): string {
    if (!text) return ""
    const qr = qrcode(0, "M")
    qr.addData(text)
    qr.make()
    return qr.createDataURL(5, 6)
}
