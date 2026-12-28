import { useCallback, useEffect, useRef, type SyntheticEvent } from "react";

export function useRoomReader() {
  const room = useRef<HTMLDetailsElement>(null);
  const scrollBeforeOpen = useRef<number | null>(null);

  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const details = event.currentTarget;
    if (event.target !== details) return;
    if (!details.open) {
      scrollBeforeOpen.current = null;
      delete details.dataset.mapOrigin;
    } else {
      // Older engines may ignore the exclusive details group name.
      details.parentElement?.querySelectorAll<HTMLDetailsElement>(":scope > .factory-project[open]").forEach((other) => {
        if (other !== details) other.open = false;
      });
      scrollBeforeOpen.current = window.scrollY;
      details.querySelector(".factory-project__body")?.scrollTo(0, 0);
    }
  };

  const close = useCallback(() => {
    const details = room.current;
    if (!details?.open) return;
    const origin = details.dataset.mapOrigin;
    delete details.dataset.mapOrigin;
    details.open = false;
    const opener = origin && document.querySelector<HTMLButtonElement>(`.factory-map [aria-controls="${origin}"]`);
    const summary = details.querySelector<HTMLElement>(":scope > summary");
    (opener || summary)?.focus({ preventScroll: true });
    // Without a saved position (opening toggle not fired yet) keep the current one.
    if (scrollBeforeOpen.current !== null) window.scrollTo({ top: scrollBeforeOpen.current, behavior: "instant" });
    scrollBeforeOpen.current = null;
    if (opener) return;
    // Switching from the reader can select a room outside the original viewport.
    const heading = summary?.querySelector(".factory-project__heading");
    if (!heading) return;
    const box = heading.getBoundingClientRect();
    const top = document.querySelector(".live-top")?.getBoundingClientRect().bottom ?? 0;
    const bottom = document.querySelector(".market-bar")?.getBoundingClientRect().top ?? window.innerHeight;
    if (box.top < top || box.bottom > bottom) {
      heading.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }, []);

  useEffect(() => {
    // Always installed and gated on the live open state, so a room opened by
    // switchRoom dismisses before its toggle event or any render happens.
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !room.current?.open) return;
      event.preventDefault();
      close();
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [close]);

  const switchRoom = (step: -1 | 1) => {
    const details = room.current;
    if (!details?.open || !details.parentElement) return;
    const rooms = Array.from(details.parentElement.querySelectorAll<HTMLDetailsElement>(":scope > .factory-project"));
    if (rooms.length < 2) return;
    const next = rooms[(rooms.indexOf(details) + step + rooms.length) % rooms.length];
    // Close synchronously so only the new room is open for an immediate Escape,
    // even where the exclusive group name is unsupported.
    details.open = false;
    if (details.dataset.mapOrigin) {
      next.dataset.mapOrigin = details.dataset.mapOrigin;
      delete details.dataset.mapOrigin;
    }
    next.open = true;
    next.querySelector<HTMLButtonElement>(`[data-room-step="${step}"]`)?.focus({ preventScroll: true });
  };

  return { room, onToggle, close, switchRoom };
}
