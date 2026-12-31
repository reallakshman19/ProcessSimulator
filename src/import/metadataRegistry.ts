export interface NodeEngineeringMetadata {
  nodeId: string;
  sourceComponentId: string;
  entityType: string;
  subtype?: string;
  pipelineRef?: string;
  assemblyId?: string;
  assemblyRole?: string;
  pipingClass?: string;
  material?: string;
  schedule?: string;
  rating?: string;
  nominalSize?: string;
  odMm?: number;
  wallThicknessMm?: number;
  dryMassKg?: number;
  fluid?: string;
  temperatureC?: number;
  pressureKPa?: number;
  insulationSpec?: string;
  insulationThicknessMm?: number;
  catalogueRecordId?: string;
  catalogueSource?: string;
  catalogueRevision?: string;
  supportRestraints?: string[];
  diagnostics?: { severity: string; code: string; message: string }[];
}

class EngineeringMetadataRegistry {
  private map = new Map<string, NodeEngineeringMetadata>();
  private byComponent = new Map<string, string>();

  set(nodeId: string, meta: NodeEngineeringMetadata): void {
    this.map.set(nodeId, meta);
    this.byComponent.set(meta.sourceComponentId, nodeId);
  }

  get(nodeId: string): NodeEngineeringMetadata | undefined {
    return this.map.get(nodeId);
  }

  getByComponentId(compId: string): NodeEngineeringMetadata | undefined {
    const nid = this.byComponent.get(compId);
    return nid ? this.map.get(nid) : undefined;
  }

  listAll(): NodeEngineeringMetadata[] {
    return Array.from(this.map.values());
  }

  clear(): void {
    this.map.clear();
    this.byComponent.clear();
  }
}

export const metadataRegistry = new EngineeringMetadataRegistry();
