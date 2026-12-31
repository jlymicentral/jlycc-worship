import { expect, it, vi } from "vitest"
import { singleClick } from "./singleClick"

it("runs a single click once, and a double click cancels it", () => {
    vi.useFakeTimers()
    const action = vi.fn()
    const click = singleClick()

    click.run(action)
    vi.advanceTimersByTime(300)
    expect(action).toHaveBeenCalledTimes(1)

    click.run(action)
    click.run(action)
    click.cancel()
    vi.runAllTimers()
    expect(action).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
})
