import { useEffect, useState } from "react";
import { deploymentRevision, factoryEntryUrl } from "./factoryRelease";

export default function FactoryUpdateNotice({ refreshedAt }: { refreshedAt: number }) {
  const current = deploymentRevision(document);
  const [published, setPublished] = useState<string | null>(null);

  useEffect(() => {
    if (!current) return;
    let disposed = false;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error("Release check timed out.")), 10000);
    const url = new URL(import.meta.env.BASE_URL, window.location.origin);
    url.searchParams.set("factory-build", String(Math.floor(refreshedAt / 60000)));
    async function checkRelease() {
      try {
        const response = await fetch(url, {
          signal: controller.signal, cache: "no-store", credentials: "omit", redirect: "error"
        });
        if (!response.ok) throw new Error(`Release check returned HTTP ${response.status}.`);
        const latest = deploymentRevision(new DOMParser().parseFromString(await response.text(), "text/html"));
        if (!latest) throw new Error("Missing or invalid deployment revision.");
        if (!controller.signal.aborted) setPublished(latest);
      } catch (error) {
        if (!disposed) console.warn("Could not check the published Factory version.", error);
      } finally {
        clearTimeout(timeout);
      }
    }
    void checkRelease();
    return () => { disposed = true; clearTimeout(timeout); controller.abort(); };
  }, [current, refreshedAt]);

  if (!published || published === current) return null;
  return (
    <div className="factory-notice factory-toolbar" role="status">
      <p>The Factory has changed. Reload this view to update the rooms.</p>
      <button type="button" onClick={() => window.location.replace(factoryEntryUrl(window.location.href, published))}>
        Reload Factory
      </button>
    </div>
  );
}
