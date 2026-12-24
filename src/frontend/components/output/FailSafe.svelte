<script lang="ts">
    import { fade } from "svelte/transition"
    import { special } from "../../stores"
    import Image from "../media/Image.svelte"
    import { clampFadeMs } from "./failSafe"

    export let plain = false // the Black button: no logo, instant

    $: logo = plain ? "" : $special.failSafe?.logo || ""
    $: duration = plain ? 0 : clampFadeMs($special.failSafe?.fadeMs)
</script>

<!-- covers every layer; the live content underneath is left untouched -->
<div class="failSafe" transition:fade={{ duration }}>
    {#if logo}
        <Image path={logo} mediaStyle={{ fit: "contain" }} />
    {/if}
</div>

<style>
    .failSafe {
        position: absolute;
        inset: 0;
        z-index: 100;
        background-color: black;
    }
</style>
