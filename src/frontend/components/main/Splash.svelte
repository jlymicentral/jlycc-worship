<script lang="ts">
    import { special, version } from "../../stores"
    import Icon from "../helpers/Icon.svelte"
    import Link from "../inputs/Link.svelte"
    import Center from "../system/Center.svelte"
    import Votd from "./votd/Votd.svelte"

    let links: string[] = []
    function extractLinksAndCleanText(text: string) {
        links = []

        // extract and remove links from <a> tags
        const textWithoutATags = text.replace(/<a\s[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>.*?<\/a>/gi, (_match, url) => {
            links.push(url)
            return ""
        })
        // extract and remove raw links from plain text
        const finalText = textWithoutATags.replace(/https?:\/\/[^\s<>"']+/gi, (url) => {
            links.push(url)
            return ""
        })

        return finalText.replaceAll("\n", "<br>").replace(/\s+/g, " ").trim()
    }
</script>

<Center class="context #splash splash-center">
    <h1><img class="wordmark" src="./assets/my-worship-wordmark.png" alt="My Worship" draggable="false" /></h1>
    <p style="opacity: 0.7;">v{$version}</p>
    {#if $special.splashText}
        <p style="padding-top: 30px">
            {@html extractLinksAndCleanText($special.splashText)}
            <span class="links" style="display: flex;flex-direction: column;align-items: center;">
                {#each links as link}
                    <Link url={link}>
                        {link.replace(/^(https?:\/\/)/, "")}
                        <Icon id="launch" white />
                    </Link>
                {/each}
            </span>
        </p>
    {/if}

    {#if $special.votd !== false}
        <Votd />
    {/if}
</Center>

<style>
    h1 {
        font-size: 4em;
        overflow: initial;
    }

    h1 .wordmark {
        display: block;
        width: 6em;
        max-width: min(80vw, 100%);
        height: auto;
        margin: 0 auto;
        user-select: none;
        -webkit-user-drag: none;
    }

    p {
        overflow: initial;
    }

    :global(.splash-center) {
        justify-content: safe center !important;
        container: splash / size;
    }

    @media screen and (max-height: 500px) {
        h1 {
            font-size: 3em;
        }
    }
    @media screen and (max-height: 400px) {
        h1 {
            font-size: 2em;
        }
    }
    @media screen and (max-width: 800px) {
        h1 {
            font-size: 2em;
        }
    }
</style>
