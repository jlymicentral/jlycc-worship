export interface ApiBibleVersionDef {
    localId: string
    apiBibleId: string
    name: string
    abbreviation: string
    attributionShort: string
    attributionFull: string
    termsNote?: string
}

// Single table of supported API.Bible versions. Short attributions fit Output.svelte's 135-char limit and cite api.bible.
export const API_BIBLE_VERSIONS: readonly ApiBibleVersionDef[] = [
    {
        localId: "api-bible-nkjv",
        apiBibleId: "63097d2a0a2f7db3-01",
        name: "New King James Version (online)",
        abbreviation: "NKJV",
        attributionShort: "New King James Version®, Copyright © 1982, Thomas Nelson. All rights reserved. (api.bible)",
        attributionFull:
            "Scripture quotations taken from the New King James Version®. Copyright © 1982 by Thomas Nelson. Used by permission. All rights reserved. http://harpercollins.com — Accessed via API.Bible (https://api.bible)."
    },
    {
        localId: "api-bible-niv",
        apiBibleId: "78a9f6124f344018-01",
        name: "New International Version (online)",
        abbreviation: "NIV",
        attributionShort: "Holy Bible, New International Version®, NIV® © 1973, 1978, 1984, 2011 by Biblica, Inc.® (api.bible)",
        attributionFull:
            "Scripture quotations taken from the Holy Bible, New International Version®, NIV®. Copyright © 1973, 1978, 1984, 2011 by Biblica, Inc.® Used by permission. All rights reserved worldwide. — Accessed via API.Bible (https://api.bible).",
        termsNote: "Non-commercial use only (no ads, paid subscriptions, commercial use, or AI/ML training; commercial use requires a custom Biblica license)."
    },
    {
        localId: "api-bible-csb",
        apiBibleId: "a556c5305ee15c3f-01",
        name: "Christian Standard Bible (online)",
        abbreviation: "CSB",
        attributionShort: "Christian Standard Bible®, Copyright © 2017 by Holman Bible Publishers. All rights reserved. (api.bible)",
        attributionFull:
            "Scripture quotations have been taken from the Christian Standard Bible®, Copyright © 2017 by Holman Bible Publishers. Used by permission. Christian Standard Bible® and CSB® are federally registered trademarks of Holman Bible Publishers. — Accessed via API.Bible (https://api.bible)."
    }
] as const

export interface ApiBibleAvailableVersion {
    id: string
    apiBibleId: string
    name: string
    abbreviation: string
    copyright: string
}

export function getApiBibleVersion(id?: string | null): ApiBibleVersionDef | undefined {
    if (!id) return undefined
    return API_BIBLE_VERSIONS.find((v) => v.localId === id || v.apiBibleId === id)
}

export const isOnlineApiBible = (id?: string | null): boolean => Boolean(getApiBibleVersion(id))
