// The signed-in user, shared across pages; null when signed out.
export function useMe() {
  const me = useState('me', () => undefined);
  const refresh = async () => { me.value = (await useRequestFetch()('/api/me')).user; };
  return { me, refresh };
}
