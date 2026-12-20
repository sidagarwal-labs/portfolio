import { useId, type CSSProperties } from "react";
import { ExternalLink } from "lucide-react";
import { apps, type AppId } from "./apps";
import { isRecycled, type EntryId, type FolderOrganization } from "./folderOrganization";

const guided: AppId[] = ["arxiv", "robotvacuum", "factory", "nvdocs", "hireme", "finmodels", "reader"];

function hostOf(href: string) {
  return new URL(href).hostname.replace(/^www\./, "");
}

/* Phone home: the existing app descriptions, visible before opening anything. Opens through the home icons' path. */
function PhoneProjectGuide({ open, organization }: { open: (id: EntryId) => void; organization: FolderOrganization }) {
  const headingId = useId();
  const shown = guided.filter((id) => !isRecycled(organization, id));
  if (!shown.length) return null;
  return (
    <section className="os-home__guide" aria-labelledby={headingId}>
      <h2 id={headingId}>Start with a project</h2>
      <ul aria-label="Project guide">
        {shown.map((id) => {
          const def = apps[id];
          const Icon = def.icon;
          return (
            <li key={id}>
              <button type="button" onClick={() => open(id)}>
                <span className="os-home__guide-tile" style={{ "--tint": def.tint } as CSSProperties} aria-hidden="true"><Icon size={22} strokeWidth={1.7} /></span>
                <span className="os-home__guide-title">{def.label}</span>
                <span className="os-home__guide-desc">{def.blurb}</span>
                {def.kind === "link" && (
                  <span className="os-home__guide-host"><ExternalLink size={12} aria-hidden="true" />{hostOf(def.href)}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default PhoneProjectGuide;
