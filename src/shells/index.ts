import { AppShell } from "../ui/AppShell";
import { ArchitectShell } from "./ArchitectShell";
import { KidsAppShell } from "./KidsAppShell";
import { getAudienceShell, listAudienceShells, registerAudienceShell, type AudienceShellDef } from "./registry";

registerAudienceShell({ id: "studio", label: "Pro Studio", icon: "🛠", tagline: "Full engineering, architecture, CAD/BIM & timeline workspace", component: AppShell });
registerAudienceShell({ id: "architect", label: "Architect & BIM", icon: "🏛️", tagline: "IFC/DXF floorplans, sun-path studies, section boxes & thermal zones", component: ArchitectShell });
registerAudienceShell({ id: "kids", label: "Kids STEM Lab", icon: "🧪", tagline: "Friendly What-If experiments, When→Then rules & science projects", component: KidsAppShell });

export { getAudienceShell, listAudienceShells, registerAudienceShell, type AudienceShellDef };
