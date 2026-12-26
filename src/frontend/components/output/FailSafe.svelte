<script lang="ts">
    import { fade } from "svelte/transition"
    import { special } from "../../stores"
    import Image from "../media/Image.svelte"
    import { clampFadeMs, DEFAULT_LOGO } from "./failSafe"

    export let plain = false // the Black button: no logo, instant
    export let branded = false // the Logo button: always shows a picture

    $: logo = plain ? "" : $special.failSafe?.logo || ""
    $: duration = plain ? 0 : clampFadeMs($special.failSafe?.fadeMs)
</script>

<!-- covers every layer; the live content underneath is left untouched -->
<div class="failSafe" transition:fade={{ duration }}>
    {#if logo}
        <Image path={logo} mediaStyle={{ fit: "contain" }} />
    {:else if branded}
        <img src={DEFAULT_LOGO} alt="Logo" />
    {/if}
</div>

<style>
    .failSafe {
        position: absolute;
        inset: 0;
        z-index: 100;
        background-color: black;
    }

    img {
        width: 100%;
        height: 100%;
        object-fit: contain;
        padding: 15%;
        box-sizing: border-box;
    }
</style>
