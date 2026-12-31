/** Work written as a generator that yields between batches. */
export function runNow<T>(work: Generator<void, T>): T {
    let step = work.next()
    while (!step.done) step = work.next()
    return step.value
}

/** The same work in short turns, so the window keeps drawing and taking clicks in between. */
export async function runInSlices<T>(work: Generator<void, T>, sliceMs = 12): Promise<T> {
    let step = work.next()
    let started = performance.now()
    while (!step.done) {
        if (performance.now() - started >= sliceMs) {
            await new Promise((resolve) => setTimeout(resolve, 0))
            started = performance.now()
        }
        step = work.next()
    }
    return step.value
}

export const BATCH = 200 // verses between yields
