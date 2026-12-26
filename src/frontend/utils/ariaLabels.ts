// Icon-only buttons show their name as a tooltip (data-title), which screen readers ignore: copy it to aria-label.
interface Named {
  textContent: string | null;
  getAttribute(name: string): string | null;
}

// The app drops button focus on every key so Space keeps driving slides after a click.
// A button reached with Tab is different: Enter and Space must press it.
let tabbed = false
export const mouseUsed = () => (tabbed = false)

export function pressesFocusedButton(key: string, focused: string | undefined) {
    if (key === "Tab") tabbed = true
    return tabbed && focused === "BUTTON" && (key === "Enter" || key === " ")
}

if (typeof window !== "undefined") {
    window.addEventListener("mousedown", mouseUsed, true)
    // capture, so no app shortcut handler can swallow the press
    window.addEventListener("keydown", (e) => pressesFocusedButton(e.key, document.activeElement?.nodeName) && e.stopImmediatePropagation(), true)
}

export function accessibleName(button: Named): string | null {
  const tip = button.getAttribute("data-title");
  if (!tip || (button.textContent || "").trim() || button.getAttribute("title"))
    return null;
  if (
    button.getAttribute("aria-label") !== null &&
    button.getAttribute("data-autolabel") === null
  )
    return null;
  return tip.replace(/<[^>]*>/g, "");
}

export function nameIconButtons(root: HTMLElement) {
  const apply = () => {
    root.querySelectorAll('button[data-title], [role="button"][data-title], [role="switch"][data-title]').forEach((button) => {
      const name = accessibleName(button);
      if (!name || button.getAttribute("aria-label") === name) return;
      button.setAttribute("aria-label", name);
      button.setAttribute("data-autolabel", "");
    });
  };
  apply();
  // aria-label is not watched, so this never triggers itself
  const observer = new MutationObserver(apply);
  observer.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-title"],
  });
  return () => observer.disconnect();
}
