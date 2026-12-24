<script lang="ts">
    import { activeInteractions, interactions, openedInteractionId, shows } from "../../../stores"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import { generateSlide } from "./interactionSlides"
    import T from "../../helpers/T.svelte"
    import { onMount } from "svelte"

    $: openedId = $openedInteractionId
    $: openedInteraction = $interactions[openedId] || null
    // console.log(openedInteraction)

    $: isActive = $activeInteractions.includes(openedId)

    let showExists = false
    onMount(() => {
        const showId = `interaction-${openedId}`
        showExists = !!$shows[showId]
    })
</script>

<div class="padding">
    {#if openedId}
        {#if openedInteraction?.inputs?.length}
            <!-- Generate slides -->
            {#if !isActive || !showExists}
                <MaterialButton variant="outlined" icon="slide" style="width: 100%;justify-content: left;" on:click={() => generateSlide("players")} white><T id="interaction.generate_slide" />: Players</MaterialButton>
                <MaterialButton variant="outlined" icon="slide" style="width: 100%;justify-content: left;" on:click={() => generateSlide("question")} white><T id="interaction.generate_slide" />: Question</MaterialButton>
                <MaterialButton variant="outlined" icon="slide" style="width: 100%;justify-content: left;" on:click={() => generateSlide("chart")} white><T id="interaction.generate_slide" />: Chart</MaterialButton>
                <MaterialButton variant="outlined" icon="slide" style="width: 100%;justify-content: left;" on:click={() => generateSlide("leaderboard")} white><T id="interaction.generate_slide" />: Leaderboard</MaterialButton>
            {/if}
        {/if}
    {/if}
</div>

<style>
    .padding {
        padding: 10px;

        display: flex;
        flex-direction: column;
        align-items: center;
        flex: 1;
        box-sizing: border-box;
    }
</style>
