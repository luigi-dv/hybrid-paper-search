<script lang="ts">
    import { page } from "$app/state";
</script>

<svelte:head><title>{page.status} - Paper search</title></svelte:head>

<h1>{page.status === 404 ? "This page does not exist" : "Something went wrong"}</h1>
<p><a href="/">Search papers</a></p>
