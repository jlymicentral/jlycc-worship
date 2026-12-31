/**
 * Runs `run` on a few items at a time. Every pending request to the main process listens for every
 * reply, so asking for a whole song library at once freezes the window.
 */
export async function inBatches<T, R>(items: T[], run: (item: T) => Promise<R> | R, size = 25): Promise<R[]> {
    const results: R[] = []
    for (let i = 0; i < items.length; i += size) results.push(...(await Promise.all(items.slice(i, i + size).map(run))))
    return results
}
