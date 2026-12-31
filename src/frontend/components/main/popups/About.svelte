<script lang="ts">
    // name and version only; legal notices are in Licenses
    import { version } from "../../../stores"
</script>

<div class="logo">
    <img style="height: 35px;" src="./import-logos/myworship.webp" alt="My Worship logo" draggable={false} />
    <h1 style="color: var(--text);font-size: 1.7em;">My Worship</h1>
</div>
<p data-testid="about-version">v{$version}</p>

<style>
    .logo {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        min-width: 280px;
    }
    p {
        text-align: center;
        font-size: 0.8em;
        opacity: 0.8;
    }
</style>
