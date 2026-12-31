// Shared, dependency-free UXML document codec for Studio and the Node CLI.
const TOPOLOGY_SECTION_MAP = [
  ["sources", "Sources"], ["mappings", "Mappings"], ["pipelines", "Pipelines"], ["components", "Components"],
  ["anchors", "Anchors"], ["ports", "Ports"], ["segments", "Segments"], ["supports", "Supports"],
  ["topologyHints", "TopologyHints"], ["rayEvidence", "RayEvidence"], ["lossContract", "LossContract"], ["diagnostics", "Diagnostics"],
];

const STUDIO_SINGLETON_MAP = [
  ["solver", "Solver"], ["camera", "Camera"], ["cutaway", "Cutaway"], ["lighting", "Lighting"],
  ["macroAssembly", "MacroAssembly"], ["packExtensions", "PackExtensions"],
];

const STUDIO_ARRAY_MAP = [
  ["materials", "Materials"], ["importedAssets", "ImportedAssets"], ["sceneNodes", "SceneNodes"],
  ["componentBindings", "ComponentBindings"], ["params", "Params"], ["rules", "Rules"], ["joints", "Joints"],
  ["simCompartments", "SimCompartments"], ["simLinks", "SimLinks"], ["scenarios", "Scenarios"],
  ["emitters", "Emitters"], ["colliders", "Colliders"], ["annotations", "Annotations"],
  ["audioCues", "AudioCues"], ["storyboard", "Storyboard"], ["timelineTracks", "TimelineTracks"],
];

export const escapeXmlAttr = (v) =>
  String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function toUxmlXml(graph) {
  const isStudioFull =
    graph.profile === "UXML-STUDIO-FULL" ||
    graph.schemaVersion === "uxml-scene-v2" ||
    Boolean(graph.solver || graph.sceneNodes?.length || graph.params?.length || graph.simCompartments?.length);

  const lines = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<UXML schemaVersion="${escapeXmlAttr(graph.schemaVersion || (isStudioFull ? "uxml-scene-v2" : "uxml-topology-v1"))}" profile="${escapeXmlAttr(graph.profile || (isStudioFull ? "UXML-STUDIO-FULL" : "UXML-TOPOLOGY-FULL"))}">`,
    `  <Header data="${escapeXmlAttr(JSON.stringify(graph.header ?? {}))}" />`,
    `  <Units data="${escapeXmlAttr(JSON.stringify(graph.units ?? {}))}" />`,
    `  <Adapter data="${escapeXmlAttr(JSON.stringify(graph.adapter ?? {}))}" />`,
  ];

  for (const [k, tag] of TOPOLOGY_SECTION_MAP) {
    const arr = graph[k];
    if (!Array.isArray(arr) || !arr.length) {
      lines.push(`  <${tag} />`);
      continue;
    }
    lines.push(`  <${tag}>`);
    for (const item of arr) lines.push(`    <Item data="${escapeXmlAttr(JSON.stringify(item))}" />`);
    lines.push(`  </${tag}>`);
  }

  if (isStudioFull) {
    for (const [k, tag] of STUDIO_SINGLETON_MAP) {
      const obj = graph[k];
      if (obj !== undefined && obj !== null) {
        lines.push(`  <${tag} data="${escapeXmlAttr(JSON.stringify(obj))}" />`);
      }
    }
    for (const [k, tag] of STUDIO_ARRAY_MAP) {
      const arr = graph[k];
      if (!Array.isArray(arr) || !arr.length) {
        lines.push(`  <${tag} />`);
        continue;
      }
      lines.push(`  <${tag}>`);
      for (const item of arr) lines.push(`    <Item data="${escapeXmlAttr(JSON.stringify(item))}" />`);
      lines.push(`  </${tag}>`);
    }
  }

  lines.push(`</UXML>`);
  return lines.join("\n") + "\n";
}


const singletons = new Map([
  ["Header", "header"], ["Units", "units"], ["Adapter", "adapter"],
  ...STUDIO_SINGLETON_MAP.map(([key, tag]) => [tag, key]),
]);
const collections = new Map([...TOPOLOGY_SECTION_MAP, ...STUDIO_ARRAY_MAP].map(([key, tag]) => [tag, key]));
const entities = new Map([["lt", "<"], ["gt", ">"], ["amp", "&"], ["apos", "'"], ["quot", '"']]);
const invalidXmlChar = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;

function decodeAttribute(value) {
  return value.replace(/&(?:(#x[\da-fA-F]+|#\d+|\w+);)?/g, (_, name) => {
    if (entities.has(name)) return entities.get(name);
    if (name?.startsWith("#")) {
      const code = name[1] === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      if (code <= 0x10ffff && !invalidXmlChar.test(String.fromCodePoint(code))) return String.fromCodePoint(code);
    }
    throw Error("Unsupported XML entity or invalid character reference.");
  });
}

function jsonRecord(attrs, tag) {
  if (attrs.data === undefined && tag !== "Item") return { ...attrs };
  if (!attrs.data || Object.keys(attrs).length !== 1) throw Error("Expected one data attribute on " + tag);
  const result = JSON.parse(attrs.data, (key, value) => {
    if (["__proto__", "prototype", "constructor"].includes(key)) throw Error("Reserved key in " + tag);
    if (typeof value === "number" && !Number.isFinite(value)) throw Error("Invalid number in " + tag);
    return value;
  });
  if (!result || typeof result !== "object" || Array.isArray(result)) throw Error("Expected a JSON record in " + tag);
  return result;
}

// Recognize only the UXML grammar: one document, singleton or array sections,
// and data-bearing Items. Consume every character. No DTD, text or CDATA.
export function readUxmlDocument(input, paired = false) {
  const xml = input.replace(/^\uFEFF/, "");
  if (invalidXmlChar.test(xml)) throw Error("Invalid XML character.");
  let pos = 0;
  const take = pattern => {
    pattern.lastIndex = pos;
    const m = pattern.exec(xml);
    if (m) pos = pattern.lastIndex;
    return m;
  };
  const fail = message => { throw Error(message + " at XML offset " + pos); };
  const space = () => take(/[ \t\r\n]+/y);
  function skip() {
    space();
    while (xml.startsWith("<!--", pos)) {
      const end = xml.indexOf("--", pos + 4);
      if (end < 0 || xml[end + 2] !== ">") fail("Invalid XML comment");
      pos = end + 3;
      space();
    }
  }
  function open() {
    const tag = take(/<([A-Za-z_][\w.-]*)/y)?.[1];
    if (!tag) fail("Expected element");
    const attrs = Object.create(null);
    while (space()) {
      const attr = take(/([A-Za-z_][\w.:-]*)[ \t\r\n]*=[ \t\r\n]*(?:"([^"<]*)"|'([^'<]*)')/y);
      if (!attr) break;
      const key = attr[1];
      if (Object.hasOwn(attrs, key) || ["__proto__", "constructor", "prototype"].includes(key)) fail("Duplicate or reserved attribute");
      attrs[key] = decodeAttribute(attr[2] ?? attr[3]);
    }
    const end = take(/\/?>/y);
    if (!end) fail("Invalid opening tag");
    return { tag, attrs, empty: end[0] === "/>" };
  }
  function close(element) {
    if (element.empty) return;
    skip();
    if (take(/<\/([A-Za-z_][\w.-]*)[ \t\r\n]*>/y)?.[1] !== element.tag) fail("Expected closing " + element.tag);
  }

  take(/<\?xml\s+version\s*=\s*(["'])1\.0\1(?:\s+encoding\s*=\s*(["'])UTF-8\2)?(?:\s+standalone\s*=\s*(["'])(?:yes|no)\3)?\s*\?>/iy);
  skip();
  const root = open();
  if (root.tag !== "UXML" || root.empty) fail("Expected a UXML document");
  for (const key of Object.keys(root.attrs)) {
    if (key !== "schemaVersion" && key !== "profile") fail("Unsupported UXML root attribute " + key);
  }
  const graph = {
    schemaVersion: root.attrs.schemaVersion ?? "uxml-topology-v1",
    profile: root.attrs.profile ?? "UXML-TOPOLOGY-FULL",
    header: {}, units: {}, adapter: {},
  };
  if (paired) {
    const expected = graph.schemaVersion === "uxml-geometry-v1" ? "UXML-GEOMETRY"
      : graph.schemaVersion === "uxml-simulation-v1" ? "UXML-SIMULATION" : null;
    if (!expected || graph.profile !== expected) fail("Unsupported paired UXML schema or profile");
  } else if (!["uxml-topology-v1", "uxml-scene-v2"].includes(graph.schemaVersion)) fail("Unsupported UXML schema");
  for (const [key] of TOPOLOGY_SECTION_MAP) graph[key] = [];
  const seen = new Set();
  skip();
  while (!xml.startsWith("</", pos)) {
    const section = open();
    const { tag, attrs } = section;
    if (seen.has(tag)) fail("Duplicate section " + tag);
    if (paired && (!["Header","Adapter","Units"].includes(tag) || !attrs.data)) fail("Invalid paired section " + tag);
    seen.add(tag);
    if (singletons.has(tag)) {
      graph[singletons.get(tag)] = jsonRecord(attrs, tag);
    } else if (collections.has(tag)) {
      if (Object.keys(attrs).length) fail("Unexpected attributes on " + tag);
      const records = [];
      skip();
      while (!section.empty && !xml.startsWith("</", pos)) {
        const item = open();
        if (item.tag !== "Item") fail("Expected Item in " + tag);
        records.push(jsonRecord(item.attrs, "Item"));
        close(item);
        skip();
      }
      if (records.length) graph[collections.get(tag)] = records;
    } else {
      fail("Unknown UXML section " + tag);
    }
    close(section);
    skip();
  }
  close(root);
  skip();
  if (pos !== xml.length || !seen.size) fail("Expected one nonempty UXML document");
  if (paired && seen.size !== 3) fail("Expected Header, Units and Adapter");
  if (!paired && !graph.units.upAxis) graph.units.upAxis = detectUxmlUpAxis(graph);
  return graph;
}

export function normalizeLengthUnit(raw) {
  if (!raw) return null;
  const s = String(raw).trim().toLowerCase();
  if (s === "mm" || /^millimet(?:er|re)s?$/.test(s)) return "mm";
  if (s === "cm" || /^centimet(?:er|re)s?$/.test(s)) return "cm";
  if (s === "m" || /^met(?:er|re)s?$/.test(s)) return "m";
  if (s === "in" || s === "inch" || s === "inches") return "in";
  if (s === "ft" || s === "foot" || s === "feet") return "ft";
  return null;
}

/**
 * Auto-detects Z-Up plant coordinates (common in CEG, CAESAR II, PDMS/E3D, AutoPIPE) vs Three.js Y-Up.
 */
export function detectUxmlUpAxis(graph) {
  if (graph.units?.upAxis === "Z_UP" || graph.units?.upAxis === "Y_UP") return graph.units.upAxis;
  const ancMap = new Map();
  for (const a of graph.anchors) {
    const list = ancMap.get(a.componentId) ?? [];
    list.push(a);
    ancMap.set(a.componentId, list);
  }
  let zVotes = 0, yVotes = 0;
  for (const c of graph.components) {
    const raw = (c.rawAttributes ?? {});
    const orient = String(raw.ORIENTATION ?? "").toUpperCase();
    if (orient === "VERTICAL") {
      const ancs = ancMap.get(c.id) ?? [];
      const a1 = ancs.find((a) => a.role.toUpperCase() === "EP1" && a.point)?.point;
      const a2 = ancs.find((a) => a.role.toUpperCase() === "EP2" && a.point)?.point;
      if (a1 && a2) {
        const dz = Math.abs(a2.z - a1.z), dy = Math.abs(a2.y - a1.y);
        if (dz > dy + 10) zVotes += 2;
        else if (dy > dz + 10) yVotes += 2;
      }
    }
    const restStr = typeof raw["ENGINEERING-RESTRAINTS"] === "string" ? raw["ENGINEERING-RESTRAINTS"] : "";
    if (restStr.includes('"REST"') && restStr.includes('"GLOBAL"') && restStr.includes('"direction":"Z"')) zVotes += 2;
    if (restStr.includes('"REST"') && restStr.includes('"GLOBAL"') && restStr.includes('"direction":"Y"')) yVotes += 2;
  }
  if (zVotes > yVotes) return "Z_UP";
  return "Y_UP";
}
