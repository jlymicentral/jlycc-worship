// holds a click back long enough for a double click to cancel it
export function singleClick(delay = 300) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const cancel = () => clearTimeout(timer)
    const run = (action: () => void) => {
        cancel()
        timer = setTimeout(action, delay)
    }
    return { run, cancel }
}
