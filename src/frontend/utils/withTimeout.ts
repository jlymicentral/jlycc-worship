/** Gives up on a promise after `ms`, or when it fails, so it cannot hold up what comes next. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | void> {
    let timer: ReturnType<typeof setTimeout>
    const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))
    return Promise.race([promise, late])
        .catch((err) => console.error(err))
        .finally(() => clearTimeout(timer))
}
