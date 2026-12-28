// P2 #11: Pure helper to select service lineup entries (songs only by default; songs + sermon decks when followDecks is ON).
export function selectLineupEntries<T extends [string, any]>(planned: T[], isSongFn: (id: string) => boolean, followDecks: boolean): T[] {
    return followDecks ? planned : planned.filter(([id]) => isSongFn(id))
}
