import type { ComponentType } from "react";
import type { AudienceShellId } from "../contracts/ir";

export interface AudienceShellDef {
  id: AudienceShellId;
  label: string;
  icon: string;
  tagline: string;
  component: ComponentType;
}

const shellRegistry = new Map<string, AudienceShellDef>();

export function registerAudienceShell(def: AudienceShellDef): void {
  shellRegistry.set(def.id, def);
}

export function listAudienceShells(): AudienceShellDef[] {
  return Array.from(shellRegistry.values());
}

export function getAudienceShell(id: AudienceShellId): AudienceShellDef | undefined {
  return shellRegistry.get(id) ?? shellRegistry.values().next().value;
}
