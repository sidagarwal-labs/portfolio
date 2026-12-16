import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";

export function useRoomReader() {
  const room = useRef<HTMLDetailsElement>(null);
  const scrollBeforeOpen = useRef(0);
  const [reading, setReading] = useState(false);

  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const details = event.currentTarget;
    if (event.target !== details) return;
    setReading(details.open);
    if (details.open) {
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
    details.open = false;
    const summary = details.querySelector<HTMLElement>(":scope > summary");
    summary?.focus({ preventScroll: true });
    window.scrollTo({ top: scrollBeforeOpen.current, behavior: "instant" });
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
    if (!reading) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !room.current?.open) return;
      event.preventDefault();
      close();
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [close, reading]);

  const switchRoom = (step: -1 | 1) => {
    const details = room.current;
    if (!details?.open || !details.parentElement) return;
    const rooms = Array.from(details.parentElement.querySelectorAll<HTMLDetailsElement>(":scope > .factory-project"));
    if (rooms.length < 2) return;
    const next = rooms[(rooms.indexOf(details) + step + rooms.length) % rooms.length];
    next.open = true;
    next.querySelector<HTMLButtonElement>(`[data-room-step="${step}"]`)?.focus({ preventScroll: true });
  };

  return { room, onToggle, close, switchRoom };
}
