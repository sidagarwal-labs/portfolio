export function deploymentRevision(doc: Document) {
  const value = doc.querySelector<HTMLMetaElement>('meta[name="portfolio-revision"]')?.content;
  return value && /^[a-f0-9]{40}$/.test(value) ? value : null;
}

/* Use the existing Pages route restoration so a cached /?p=/factory shell
   cannot mask a deployment. The revision key stays out of app history.
   Restoration turns every "~and~" in q into "&", so literal tildes travel
   percent-encoded and decode back to the same query values. */
export function factoryEntryUrl(path: string, revision: string) {
  const entry = new URL(import.meta.env.BASE_URL, window.location.origin);
  const route = new URL(path, entry);
  entry.searchParams.set("p", "/factory");
  entry.searchParams.set("factory-revision", revision);
  if (route.search) entry.searchParams.set("q", route.search.slice(1).replace(/~/g, "%7E"));
  entry.hash = route.hash;
  return entry.href;
}
