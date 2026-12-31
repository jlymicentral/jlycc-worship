<script lang="ts">
    import Link from "../../inputs/Link.svelte"
    import { CREDITS, TRADEMARKS } from "./credits"
</script>

<div class="licenses" data-testid="licenses">
    <p>Based on FreeShow © Kristoffer Vassbø and contributors · GPL-3.0 · no warranty</p>
    <p>
        <Link url="https://github.com/jlymicentral/jlycc-worship/blob/main/LICENSE">Licence text (GPL-3.0)</Link>
        <Link url="https://github.com/jlymicentral/jlycc-worship">Source code</Link>
    </p>

    <h4>Credits</h4>
    {#each CREDITS as credit}
        <span><Link url={credit.url}>{credit.name}</Link></span>
    {/each}

    {#each TRADEMARKS as line}
        <small>{line}</small>
    {/each}
</div>

<style>
    .licenses {
        display: flex;
        flex-direction: column;
        gap: 4px;
        max-width: 520px;
        font-size: 0.9em;
    }
    p {
        display: flex;
        gap: 18px;
        white-space: normal;
    }
    small {
        opacity: 0.6;
    }
</style>
