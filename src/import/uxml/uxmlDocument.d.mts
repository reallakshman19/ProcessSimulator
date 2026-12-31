import type { UxmlAdapterGraph } from "./types";
export function escapeXmlAttr(value: string): string;
export function toUxmlXml(graph: UxmlAdapterGraph): string;
export function readUxmlDocument(input: string): UxmlAdapterGraph;
export function detectUxmlUpAxis(graph: UxmlAdapterGraph): "Z_UP" | "Y_UP";
export function normalizeLengthUnit(raw?: string | null): import("../../contracts/ir").LengthUnit | null;
