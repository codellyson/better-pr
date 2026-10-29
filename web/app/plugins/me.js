// Loads the session once per page load, on the server for the first render.
export default defineNuxtPlugin(async () => {
  const { me, refresh } = useMe();
  if (me.value === undefined) await refresh().catch(() => { me.value = null; });
});
