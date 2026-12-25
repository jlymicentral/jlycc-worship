// Right-click menus as buttons: the toolbar "Options" button opens the menu of the item last clicked

let last: Element | null = null

const hasMenu = (el: Element) => Array.from(el.classList).some((c) => c.includes("#"))

export function rememberMenuTarget(e: Event) {
    // the exact element pressed: the selection wrapper sits between it and the menu owner
    const target = e.target as Element | null
    const el = target?.closest?.(".context")
    if (el && hasMenu(el) && !el.closest(".toolbar, .contextMenu, .popup")) last = target
}

export const menuTarget = () => (last?.isConnected ? last : null)

// the same events a right-click sends, so selection and the menu behave exactly as they do there
export function openMenuFor(target: Element, anchor: Element) {
    const box = anchor.getBoundingClientRect()
    const init = { bubbles: true, cancelable: true, clientX: box.left, clientY: box.bottom, button: 2, buttons: 2 }
    for (const type of ["mousedown", "mouseup", "contextmenu"]) target.dispatchEvent(new MouseEvent(type, init))
}
