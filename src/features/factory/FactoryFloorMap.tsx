import type { ReactNode } from "react";

export default function FactoryFloorMap({ studio, tools, models, motion }: {
  studio: ReactNode[]; tools: ReactNode[]; models: ReactNode[];
  motion: "off" | "paused" | "on";
}) {
  const floors = [
    { id: "studio", title: "My projects & local ML", rooms: studio },
    { id: "tools", title: "Open source / Developer tools", rooms: tools },
    { id: "models", title: "Open source / Search & evaluation", rooms: models }
  ].filter(({ rooms }) => rooms.length);
  return (
    <nav aria-label="Factory floor map" className="factory-projects" data-motion={motion}>
      <svg className="factory-roof" aria-hidden="true" viewBox="0 0 640 48" preserveAspectRatio="none" shapeRendering="crispEdges">
        <path fill="#ffce90" d="M512 7h14v3h4v4h3v13h-3v4h-4v3h-14v-3h-4v-4h-3V14h3v-4h4z" />
        <path fill="#f6daa9" d="M33 8h2v2h-2zm137 10h3v2h-3zm225-6h2v2h-2zm212-5h3v2h-3z" />
        <g className="factory-cloud" fill="#e7b8bc">
          <path d="M64 20h13v-5h10v-3h9v5h11v3h14v2H64zM278 11h8V7h11v2h5v2h15v2h-39z" />
        </g>
        <path fill="#63536e" d="M0 28h24v9h24V27h6v-9h9v9h13v8h53v-6h55v9h68V26h19v6h42v7h29v-7h33V17h14v15h38v-7h12v10h37v-5h23v7h23v-9h33V18h14v10h38v-7h23v13h16v-8h4v22H0z" />
        <path fill="#1a2035" d="M0 43h20v-8h56v8h64V24h29v19h54V31h42v12h20V22h62v21h93V31h26v12h98V18h6V8h4v10h5v25h61v5H0z" />
        <path fill="#85d4cf" d="M146 30h15v2h-15zm0 5h15v2h-15zm144-9h52v2h-52zm0 5h52v2h-52zm0 5h52v2h-52z" />
        <path className="factory-beacon" fill="#ff9b79" d="M569 5h6v4h-6z" />
      </svg>
      {floors.map(({ id, title, rooms }, index) => (
        <section className="factory-level" key={id} aria-labelledby={`floor-${id}`}>
          <h3 id={`floor-${id}`}><span>{String(floors.length - index).padStart(2, "0")}</span>{title}</h3>
          <div className="factory-level__rooms">{rooms}</div>
        </section>
      ))}
    </nav>
  );
}
