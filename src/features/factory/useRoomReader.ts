import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";

export function useRoomReader() {
  const room = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const scrollBeforeOpen = useRef<number | null>(null);

  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const details = event.currentTarget;
    if (event.target !== details) return;
    setOpen(details.open);
    if (!details.open) {
      scrollBeforeOpen.current = null;
    } else {
      // Older engines may ignore the exclusive details group name.
      details.closest(".factory-projects")?.querySelectorAll<HTMLDetailsElement>(".factory-project[open]").forEach((other) => {
        if (other !== details) other.open = false;
      });
      scrollBeforeOpen.current = window.scrollY;
      const reader = details.querySelector(".factory-project__body");
      reader?.scrollTo(0, 0);
      if (reader && getComputedStyle(reader).position === "sticky") {
        reader.scrollIntoView({ block: "nearest", behavior: "instant" });
      }
    }
  };

  const close = useCallback(() => {
    const details = room.current;
    if (!details?.open) return;
    details.open = false;
    const summary = details.querySelector<HTMLElement>(":scope > summary");
    summary?.focus({ preventScroll: true });
    // Without a saved position (opening toggle not fired yet) keep the current one.
    if (scrollBeforeOpen.current !== null) window.scrollTo({ top: scrollBeforeOpen.current, behavior: "instant" });
    scrollBeforeOpen.current = null;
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
    const building = details?.closest(".factory-projects");
    if (!details?.open || !building) return;
    const rooms = Array.from(building.querySelectorAll<HTMLDetailsElement>(".factory-project"));
    if (rooms.length < 2) return;
    const next = rooms[(rooms.indexOf(details) + step + rooms.length) % rooms.length];
    // Close synchronously so only the new room is open for an immediate Escape,
    // even where the exclusive group name is unsupported.
    details.open = false;
    next.open = true;
    next.querySelector<HTMLButtonElement>(`[data-room-step="${step}"]`)?.focus({ preventScroll: true });
  };

  return { room, open, onToggle, close, switchRoom };
}
