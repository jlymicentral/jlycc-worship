// Outside the component on purpose: assigning `box.scrollTop` inside a reactive statement marks `box`
// as changed, which runs the statement again forever and freezes the window.
export function scrollToEnd(box: HTMLElement) {
    queueMicrotask(() => (box.scrollTop = box.scrollHeight))
}

export function isNearBottom(box: Pick<HTMLElement, "scrollHeight" | "scrollTop" | "clientHeight">, threshold = 48): boolean {
    return box.scrollHeight - box.scrollTop - box.clientHeight <= threshold
}
