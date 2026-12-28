import { useEffect, useState, type RefObject } from "react";

export type FloorRoom = { number: number; name: string; mode: string };

export const roomDomId = (roomNumber: number) => `factory-room-${roomNumber}`;

/** One button per rendered room. The open room is read from the real DOM so every way of opening or closing stays in sync. */
export default function FactoryFloorMap({ rooms, projects }: { rooms: FloorRoom[]; projects: RefObject<HTMLElement> }) {
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const grid = projects.current;
    if (!grid) return;
    const sync = () => setOpenId(grid.querySelector(":scope > .factory-project[open]")?.id ?? null);
    sync();
    // toggle does not bubble, but it can be captured.
    grid.addEventListener("toggle", sync, true);
    return () => grid.removeEventListener("toggle", sync, true);
  }, [projects, rooms.length]);

  const choose = (id: string) => {
    const details = document.getElementById(id);
    if (!(details instanceof HTMLDetailsElement)) return;
    if (details.open) {
      details.open = false;
      return;
    }
    details.dataset.mapOrigin = id;
    details.open = true;
    details.querySelector<HTMLElement>(":scope > .factory-project__body")?.focus({ preventScroll: true });
  };

  return (
    <nav aria-label="Factory floor map" className="factory-map">
      <ol>
        {rooms.map((room) => {
          const id = roomDomId(room.number);
          const open = openId === id;
          return (
            <li key={id} data-mode={room.mode}>
              <button type="button" aria-expanded={open} aria-controls={id} onClick={() => choose(id)}>
                <span className="factory-map__number">{String(room.number).padStart(2, "0")}</span>
                <span className="factory-map__name">{room.name}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
