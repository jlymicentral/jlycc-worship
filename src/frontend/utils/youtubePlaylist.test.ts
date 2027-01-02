import { describe, expect, it } from "vitest"
import { dedupePlaylistVideos, extractChannelVideosUrl, extractPlaylistId, parsePlaylistPage } from "../../electron/data/youtubePlaylist"

describe("youtubePlaylist", () => {
    it("extracts playlist ids from standard urls, watch urls, and bare ids", () => {
        expect(extractPlaylistId("https://www.youtube.com/playlist?list=PLabcdefghijkl1234")).toBe("PLabcdefghijkl1234")
        expect(extractPlaylistId("https://youtube.com/watch?v=dQw4w9WgXcQ&list=PLxyz9876543210&index=2")).toBe("PLxyz9876543210")
        expect(extractPlaylistId("https://youtu.be/dQw4w9WgXcQ?list=PLshortlist12345")).toBe("PLshortlist12345")
        expect(extractPlaylistId("PLbareplaylist123456")).toBe("PLbareplaylist123456")
        expect(extractPlaylistId("https://example.com/not-youtube")).toBe("")
        expect(extractPlaylistId("")).toBe("")
    })

    it("parses lockupViewModel items, skips unavailable titles, and captures first continuation token", () => {
        const data = {
            metadata: { playlistMetadataRenderer: { title: "Synthetic Loops" } },
            contents: {
                twoColumnBrowseResultsRenderer: {
                    tabs: [
                        {
                            tabRenderer: {
                                content: {
                                    sectionListRenderer: {
                                        contents: [
                                            {
                                                itemSectionRenderer: {
                                                    contents: [
                                                        {
                                                            lockupViewModel: {
                                                                contentId: "vid00000001",
                                                                metadata: { lockupMetadataViewModel: { title: { content: "Motion Loop One" } } }
                                                            }
                                                        },
                                                        {
                                                            lockupViewModel: {
                                                                contentId: "vid00000002",
                                                                metadata: { lockupMetadataViewModel: { title: { content: "[Private video]" } } }
                                                            }
                                                        },
                                                        {
                                                            lockupViewModel: {
                                                                contentId: "vid00000003",
                                                                metadata: { lockupMetadataViewModel: { title: { content: "[Deleted video]" } } }
                                                            }
                                                        },
                                                        {
                                                            continuationItemViewModel: {
                                                                continuationCommand: { innertubeCommand: { continuationCommand: { token: "TOKEN_LIST_PAGE_2" } } }
                                                            }
                                                        }
                                                    ]
                                                }
                                            },
                                            {
                                                continuationItemViewModel: {
                                                    continuationCommand: { innertubeCommand: { continuationCommand: { token: "TOKEN_FOOTER_IGNORE" } } }
                                                }
                                            }
                                        ]
                                    }
                                }
                            }
                        }
                    ]
                }
            }
        }

        const parsed = parsePlaylistPage(data)
        expect(parsed.title).toBe("Synthetic Loops")
        expect(parsed.videos).toEqual([{ id: "vid00000001", name: "Motion Loop One" }])
        expect(parsed.nextToken).toBe("TOKEN_LIST_PAGE_2")
    })

    it("parses legacy playlistVideoRenderer and continuation browse responses", () => {
        const contData = {
            onResponseReceivedActions: [
                {
                    appendContinuationItemsAction: {
                        continuationItems: [{ playlistVideoRenderer: { videoId: "leg00000001", title: { runs: [{ text: "Legacy Loop" }] }, isPlayable: true } }, { playlistVideoRenderer: { videoId: "leg00000002", title: { runs: [{ text: "Unplayable" }] }, isPlayable: false } }, { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: "TOKEN_PAGE_3" } } } }]
                    }
                }
            ]
        }

        const parsed = parsePlaylistPage(contData)
        expect(parsed.videos).toEqual([{ id: "leg00000001", name: "Legacy Loop" }])
        expect(parsed.nextToken).toBe("TOKEN_PAGE_3")
    })

    it("skips ids that are not 11-char video ids (no slicing) and caps titles", () => {
        const parsed = parsePlaylistPage({ onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [{ lockupViewModel: { contentId: "PLvideoListIdThatIsLong", metadata: { lockupMetadataViewModel: { title: { content: "A playlist" } } } } }] } }] })
        const { added, skipped } = dedupePlaylistVideos([...parsed.videos, { id: "bad id<>!!!", name: "x" }, { id: "abc12345678", name: "T".repeat(500) }])
        expect(added).toEqual([{ id: "abc12345678", name: "T".repeat(200) }])
        expect(skipped).toBe(2)
    })

    it("dedupes within a playlist, across playlists, and adds 0 on re-add", () => {
        const first = dedupePlaylistVideos(
            [
                { id: "abc12345678", name: "Loop A" },
                { id: "abc12345678", name: "Loop A duplicate" },
                { id: "def12345678", name: "Loop B" }
            ],
            []
        )
        expect(first.added).toHaveLength(2)
        expect(first.skipped).toBe(1)

        const existingIds = first.added.map((v) => v.id)
        const secondPlaylist = dedupePlaylistVideos(
            [
                { id: "def12345678", name: "Loop B overlap" },
                { id: "ghi12345678", name: "Loop C" }
            ],
            existingIds
        )
        expect(secondPlaylist.added).toEqual([{ id: "ghi12345678", name: "Loop C" }])
        expect(secondPlaylist.skipped).toBe(1)

        const reAdd = dedupePlaylistVideos(first.added, [...existingIds, "ghi12345678"])
        expect(reAdd.added).toHaveLength(0)
        expect(reAdd.skipped).toBe(2)
    })

    it("turns channel links into their Videos tab url", () => {
        expect(extractChannelVideosUrl("https://www.youtube.com/@somechannel/videos")).toBe("https://www.youtube.com/@somechannel/videos")
        expect(extractChannelVideosUrl("youtube.com/@some.channel")).toBe("https://www.youtube.com/@some.channel/videos")
        expect(extractChannelVideosUrl("https://m.youtube.com/channel/UCabcdefghij1234/featured")).toBe("https://www.youtube.com/channel/UCabcdefghij1234/videos")
        expect(extractChannelVideosUrl("https://example.com/@somechannel")).toBe("")
        expect(extractChannelVideosUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("")
    })

    it("parses the selected channel Videos tab (richGridRenderer) and its continuation", () => {
        const lockup = (id: string, title: string) => ({ richItemRenderer: { content: { lockupViewModel: { contentId: id, metadata: { lockupMetadataViewModel: { title: { content: title } } } } } } })
        const data = {
            metadata: { channelMetadataRenderer: { title: "Synthetic Channel" } },
            contents: {
                twoColumnBrowseResultsRenderer: {
                    tabs: [
                        { tabRenderer: { title: "Home", content: { sectionListRenderer: { contents: [] } } } },
                        {
                            tabRenderer: {
                                title: "Videos",
                                selected: true,
                                content: { richGridRenderer: { contents: [lockup("chn00000001", "Cross Loop"), lockup("chn00000002", "[Private video]"), { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: "CHAN_PAGE_2" } } } }] } }
                            }
                        }
                    ]
                }
            }
        }
        expect(parsePlaylistPage(data)).toEqual({ videos: [{ id: "chn00000001", name: "Cross Loop" }], nextToken: "CHAN_PAGE_2", title: "Synthetic Channel" })

        const cont = { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [lockup("chn00000003", "Cloud Loop")] } }] }
        expect(parsePlaylistPage(cont).videos).toEqual([{ id: "chn00000003", name: "Cloud Loop" }])
    })
})
