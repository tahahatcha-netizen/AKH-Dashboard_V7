// src/bridge/bundleLoader.ts
import { ObjectLoader2Factory } from "@speckle/objectloader2";
import { SpeckleLoader } from "@speckle/viewer";

// src/bridge/artifacts.ts
var TABLE_SUFFIX = {
  objects: ".eav.objects.parquet",
  paths: ".eav.paths.parquet",
  eav: ".eav.eav.parquet",
  type_eav: ".eav.type_eav.parquet",
  object_type: ".eav.object_type.parquet",
  model: ".eav.model.parquet",
  nodes: ".envelope.nodes.parquet",
  relations: ".envelope.relations.parquet",
  meta: ".envelope.meta.parquet"
};
var GEOMETRY_SHARD = /\.geometries(\.\d+)?\.parquet$/;
function bearer(token) {
  return token ? { authorization: `Bearer ${token}` } : {};
}
var VERSION_QUERY = `
  query VersionShape($projectId: String!, $modelId: String!, $versionId: String!) {
    project(id: $projectId) {
      model(id: $modelId) {
        version(id: $versionId) {
          id
          schemaVersion
          referencedObject
          sourceApplication
          message
        }
      }
    }
  }
`;
async function fetchVersionRecord(ref, token) {
  const response = await fetch(new URL("/graphql", ref.serverUrl), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...bearer(token)
    },
    body: JSON.stringify({
      query: VERSION_QUERY,
      variables: {
        projectId: ref.projectId,
        modelId: ref.modelId,
        versionId: ref.versionId
      }
    })
  });
  if (!response.ok) {
    throw new Error(`version query failed: ${response.status} ${response.statusText}`);
  }
  const body = await response.json();
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join("; "));
  const version = body.data?.project?.model?.version;
  if (!version) throw new Error("version not found");
  return version;
}
function isBundleVersion(version) {
  return version.schemaVersion === 3 && (version.referencedObject ?? "").startsWith("bundle.");
}
async function listArtifacts(ref, token) {
  const path = `/api/v2/projects/${ref.projectId}/models/${ref.modelId}/versions/${ref.versionId}/artifacts`;
  const response = await fetch(new URL(path, ref.serverUrl), {
    headers: bearer(token)
  });
  if (!response.ok) {
    throw new Error(`artifacts listing failed: ${response.status} ${response.statusText}`);
  }
  const body = await response.json();
  if (!body.files?.length) throw new Error("artifacts listing returned no files");
  return body.files;
}
async function download(file) {
  const response = await fetch(file.url);
  if (!response.ok) {
    throw new Error(`download failed for ${file.name}: ${response.status}`);
  }
  return await response.arrayBuffer();
}
async function downloadBundle(files, options = {}) {
  const includeGeometry = options.includeGeometry ?? true;
  const wanted = [];
  const shardFiles = [];
  for (const file of files) {
    if (GEOMETRY_SHARD.test(file.name)) {
      if (includeGeometry) shardFiles.push(file);
      continue;
    }
    for (const [table, suffix] of Object.entries(TABLE_SUFFIX)) {
      if (file.name.endsWith(suffix)) wanted.push({ table, file });
    }
  }
  shardFiles.sort((a, b) => a.name.localeCompare(b.name));
  const tables = /* @__PURE__ */ new Map();
  await Promise.all(
    wanted.map(async ({ table, file }) => {
      tables.set(table, await download(file));
    })
  );
  const geometryShards = await Promise.all(shardFiles.map(download));
  return { tables, geometryShards };
}

// src/bridge/bundleReader.ts
import { parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";

// src/bridge/vendored.ts
var Rel = {
  DISPLAY: 1,
  SOLID: 2,
  SUBELEMENT: 3,
  DEFINES: 4,
  HAS_MATERIAL: 5,
  HAS_COLOR: 6,
  ON_LEVEL: 7,
  DISPLAY_INSTANCE: 8,
  DEFINES_INSTANCE: 9,
  IN_COLLECTION: 10,
  IN_MODEL: 11,
  IN_ROOM: 12,
  IN_SYSTEM: 14,
  IN_GROUP: 17,
  IN_ASSEMBLY: 18,
  CONNECTS_TO: 21,
  HOSTED_ON: 22,
  BOUNDS: 23,
  PLACES: 24,
  DEFINES_MEMBER: 25,
  OBJECT_HAS_MATERIAL: 26,
  OBJECT_HAS_COLOR: 27,
  NODE_HAS_MATERIAL: 28,
  NODE_HAS_COLOR: 29,
  CENTERLINE: 30
};
var NodeKind = {
  DEFINITION: 1,
  INSTANCE: 2,
  MATERIAL: 3,
  COLOR: 4,
  LEVEL: 5,
  CONTAINER: 7
};
var MAGIC = 1329940307;
var HEADER_SIZE = 16;
var SgeoPrimitiveType = /* @__PURE__ */ ((SgeoPrimitiveType2) => {
  SgeoPrimitiveType2[SgeoPrimitiveType2["Mesh"] = 0] = "Mesh";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Line"] = 1] = "Line";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Polyline"] = 2] = "Polyline";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Polycurve"] = 3] = "Polycurve";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Curve"] = 4] = "Curve";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Arc"] = 5] = "Arc";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Circle"] = 6] = "Circle";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Points"] = 7] = "Points";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Ellipse"] = 8] = "Ellipse";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Spiral"] = 9] = "Spiral";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Box"] = 10] = "Box";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Region"] = 11] = "Region";
  SgeoPrimitiveType2[SgeoPrimitiveType2["Text"] = 12] = "Text";
  return SgeoPrimitiveType2;
})(SgeoPrimitiveType || {});
var FLAG_QUANTIZED = 1 << 0;
var FLAG_CLOSED = 1 << 1;
var FLAG_HAS_NORMALS = 1 << 4;
var FLAG_HAS_UVS = 1 << 5;
var FLAG_HAS_COLORS = 1 << 6;
var FLAG_SCREEN_ORIENTED = 1 << 9;
var FLAG_HAS_MAX_WIDTH = 1 << 10;
var UNITS = {
  0: "none",
  1: "mm",
  2: "cm",
  3: "m",
  4: "km",
  5: "in",
  6: "ft",
  7: "yd",
  8: "mi"
};
function readSgeoHeader(bytes) {
  if (bytes.byteLength < HEADER_SIZE) {
    throw new Error(`[SGEO] blob too small: ${bytes.byteLength}B < ${HEADER_SIZE}B`);
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = dv.getUint32(0, true);
  if (magic !== MAGIC) {
    throw new Error(
      `[SGEO] bad magic 0x${magic.toString(16)} (expected "SGEO"). Is this an SGEO blob (not legacy SMSH / not zstd-compressed)?`
    );
  }
  const unitsCode = dv.getUint16(8, true);
  return {
    version: dv.getUint8(4),
    primitiveType: dv.getUint8(5),
    flags: dv.getUint16(6, true),
    unitsCode,
    units: UNITS[unitsCode] ?? "m"
  };
}
function decodeSgeoMesh(bytes) {
  const header = readSgeoHeader(bytes);
  if (header.primitiveType !== 0 /* Mesh */) {
    throw new Error(
      `[SGEO] Stage-0 decodes mesh only; got primitive_type ${header.primitiveType} (${SgeoPrimitiveType[header.primitiveType] ?? "unknown"})`
    );
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const vertexCount = dv.getUint32(16, true);
  const faceIntCount = dv.getUint32(20, true);
  let off = 24;
  const align8 = (n) => n + 7 & ~7;
  const take = (start, byteLen) => bytes.slice(start, start + byteLen);
  const vBytes = take(off, vertexCount * 3 * 8);
  const vertices = new Float64Array(vBytes.buffer);
  off += vertexCount * 3 * 8;
  const fBytes = take(off, faceIntCount * 4);
  const faces = new Int32Array(fBytes.buffer);
  off += faceIntCount * 4;
  let normals;
  if (header.flags & FLAG_HAS_NORMALS) {
    off = align8(off);
    normals = new Float64Array(take(off, vertexCount * 3 * 8).buffer);
    off += vertexCount * 3 * 8;
  }
  let uvs;
  if (header.flags & FLAG_HAS_UVS) {
    off = align8(off);
    uvs = new Float64Array(take(off, vertexCount * 2 * 8).buffer);
    off += vertexCount * 2 * 8;
  }
  let colors;
  if (header.flags & FLAG_HAS_COLORS) {
    colors = new Int32Array(take(off, vertexCount * 4).buffer);
    off += vertexCount * 4;
  }
  return { header, units: header.units, vertices, faces, normals, uvs, colors };
}
function decodeSgeoLine(bytes) {
  const header = readSgeoHeader(bytes);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = [
    dv.getFloat64(32, true),
    dv.getFloat64(40, true),
    dv.getFloat64(48, true)
  ];
  const end = [
    dv.getFloat64(56, true),
    dv.getFloat64(64, true),
    dv.getFloat64(72, true)
  ];
  return { header, units: header.units, start, end };
}
function decodeSgeoPolyline(bytes) {
  const header = readSgeoHeader(bytes);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pointCount = dv.getUint32(16, true);
  const value = new Float64Array(pointCount * 3);
  let off = 24;
  for (let i = 0; i < value.length; i++) {
    value[i] = dv.getFloat64(off, true);
    off += 8;
  }
  return {
    header,
    units: header.units,
    value,
    closed: (header.flags & FLAG_CLOSED) !== 0
  };
}
var CURVE_SEGMENTS = 64;
var v3 = (dv, off) => [
  dv.getFloat64(off, true),
  dv.getFloat64(off + 8, true),
  dv.getFloat64(off + 16, true)
];
var vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
var vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
var vlen = (a) => Math.sqrt(vdot(a, a));
function readPlane(dv, off) {
  return {
    origin: v3(dv, off),
    normal: v3(dv, off + 24),
    xdir: v3(dv, off + 48),
    ydir: v3(dv, off + 72)
  };
}
function planePoint(p, rx, ry, t, out) {
  const c = Math.cos(t);
  const s = Math.sin(t);
  out.push(
    p.origin[0] + rx * c * p.xdir[0] + ry * s * p.ydir[0],
    p.origin[1] + rx * c * p.xdir[1] + ry * s * p.ydir[1],
    p.origin[2] + rx * c * p.xdir[2] + ry * s * p.ydir[2]
  );
}
var TWO_PI = Math.PI * 2;
var norm2pi = (a) => (a % TWO_PI + TWO_PI) % TWO_PI;
var inPlaneAngle = (pt, p) => {
  const d = vsub(pt, p.origin);
  return Math.atan2(vdot(d, p.ydir), vdot(d, p.xdir));
};
function tessellateArc(p, start, mid, end) {
  const r = vlen(vsub(start, p.origin));
  const a0 = inPlaneAngle(start, p);
  const dEnd = norm2pi(inPlaneAngle(end, p) - a0);
  const dMid = norm2pi(inPlaneAngle(mid, p) - a0);
  const sweep = dMid <= dEnd ? dEnd : dEnd - TWO_PI;
  const out = [];
  for (let i = 0; i <= CURVE_SEGMENTS; i++) {
    planePoint(p, r, r, a0 + sweep * i / CURVE_SEGMENTS, out);
  }
  return out;
}
function tessellateFullEllipse(p, rx, ry) {
  const out = [];
  for (let i = 0; i <= CURVE_SEGMENTS; i++) {
    planePoint(p, rx, ry, TWO_PI * i / CURVE_SEGMENTS, out);
  }
  return out;
}
function appendDedup(acc, pts) {
  let i = 0;
  if (acc.length >= 3 && pts.length >= 3 && Math.abs(acc[acc.length - 3] - pts[0]) < 1e-9 && Math.abs(acc[acc.length - 2] - pts[1]) < 1e-9 && Math.abs(acc[acc.length - 1] - pts[2]) < 1e-9) {
    i = 3;
  }
  for (; i < pts.length; i++) acc.push(pts[i]);
}
function pointsOf(g) {
  if (g.kind === "line") return [...g.start, ...g.end];
  if (g.kind === "polyline") return Array.from(g.value);
  return [];
}
function tessellateCurve(bytes, header) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const closed = (header.flags & FLAG_CLOSED) !== 0;
  const poly = (value, c = closed) => ({
    header,
    units: header.units,
    value: Float64Array.from(value),
    closed: c
  });
  switch (header.primitiveType) {
    case 5 /* Arc */: {
      const plane = readPlane(dv, 16);
      return poly(tessellateArc(plane, v3(dv, 112), v3(dv, 136), v3(dv, 160)), false);
    }
    case 6 /* Circle */: {
      const radius = dv.getFloat64(16, true);
      return poly(tessellateFullEllipse(readPlane(dv, 40), radius, radius), true);
    }
    case 8 /* Ellipse */: {
      const rx = dv.getFloat64(16, true);
      const ry = dv.getFloat64(24, true);
      return poly(tessellateFullEllipse(readPlane(dv, 48), rx, ry), true);
    }
    case 4 /* Curve */:
    case 9 /* Spiral */: {
      const count = dv.getUint32(16, true);
      const out = [];
      let off = 24;
      for (let i = 0; i < count * 3; i++) {
        out.push(dv.getFloat64(off, true));
        off += 8;
      }
      return poly(out);
    }
    case 3 /* Polycurve */: {
      const segCount = dv.getUint32(16, true);
      const acc = [];
      let off = 24;
      for (let i = 0; i < segCount; i++) {
        const blobLen = dv.getUint32(off, true);
        off += 8;
        const seg = bytes.subarray(off, off + blobLen);
        appendDedup(acc, pointsOf(decodeSgeo(seg)));
        off = off + blobLen + 7 & ~7;
      }
      return poly(acc);
    }
    default:
      return poly([]);
  }
}
function decodeSgeoText(bytes) {
  const header = readSgeoHeader(bytes);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const alignmentH = dv.getUint32(16, true);
  const alignmentV = dv.getUint32(20, true);
  const height = dv.getFloat64(24, true);
  let off = 32;
  let maxWidth = null;
  if (header.flags & FLAG_HAS_MAX_WIDTH) {
    maxWidth = dv.getFloat64(off, true);
    off += 8;
  }
  const plane = readPlane(dv, off);
  off += 96;
  const byteLen = dv.getUint32(off, true);
  off += 8;
  if (byteLen > bytes.byteLength - off) {
    throw new Error(
      `[SGEO] text byte length ${byteLen} exceeds the remaining buffer (${bytes.byteLength - off} B)`
    );
  }
  const value = new TextDecoder().decode(bytes.subarray(off, off + byteLen));
  return {
    header,
    units: header.units,
    value,
    height,
    maxWidth,
    alignmentH,
    alignmentV,
    screenOriented: (header.flags & FLAG_SCREEN_ORIENTED) !== 0,
    plane
  };
}
function decodeSgeo(bytes) {
  const header = readSgeoHeader(bytes);
  if (header.flags & FLAG_QUANTIZED) return { kind: "unsupported", header };
  switch (header.primitiveType) {
    case 0 /* Mesh */:
      return { kind: "mesh", ...decodeSgeoMesh(bytes) };
    case 1 /* Line */:
      return { kind: "line", ...decodeSgeoLine(bytes) };
    case 2 /* Polyline */:
      return { kind: "polyline", ...decodeSgeoPolyline(bytes) };
    case 5 /* Arc */:
    case 6 /* Circle */:
    case 8 /* Ellipse */:
    case 4 /* Curve */:
    case 9 /* Spiral */:
    case 3 /* Polycurve */: {
      const p = tessellateCurve(bytes, header);
      return p.value.length >= 6 ? { kind: "polyline", ...p } : { kind: "unsupported", header };
    }
    case 12 /* Text */:
      return { kind: "text", ...decodeSgeoText(bytes) };
    default:
      return { kind: "unsupported", header };
  }
}

// src/bridge/bundleReader.ts
async function readParquet(file) {
  return await parquetReadObjects({ file, compressors });
}
async function readParquetBinary(file) {
  return await parquetReadObjects({ file, compressors, utf8: false });
}
var decoder = new TextDecoder();
function asInt(value) {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  return void 0;
}
function asString(value) {
  return typeof value === "string" ? value : void 0;
}
function asBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return void 0;
}
function bytesAsString(value) {
  if (typeof value === "string") return value;
  const bytes = asBytes(value);
  return bytes ? decoder.decode(bytes) : void 0;
}
function intAt(row, column) {
  return asInt(row[column]) ?? 0;
}
var PropertyTable = class _PropertyTable {
  byKey = /* @__PURE__ */ new Map();
  static load(eavRows, pathRows, keyColumn) {
    const table = new _PropertyTable();
    if (!eavRows?.length) return table;
    const pathById = /* @__PURE__ */ new Map();
    for (const row of pathRows) {
      const path = asString(row.path);
      if (path) pathById.set(intAt(row, "path_index"), path);
    }
    for (const row of eavRows) {
      const path = pathById.get(intAt(row, "path_index"));
      if (!path) continue;
      const value = coalesce(row);
      if (value === void 0) continue;
      const key = intAt(row, keyColumn);
      let values = table.byKey.get(key);
      if (!values) {
        values = /* @__PURE__ */ new Map();
        table.byKey.set(key, values);
      }
      values.set(path, value);
    }
    return table;
  }
  get(key, path) {
    return this.byKey.get(key)?.get(path);
  }
  getString(key, path) {
    const value = this.get(key, path);
    return typeof value === "string" ? value : void 0;
  }
  /**
   * The rows under a dotted prefix, rebuilt into nested objects with the prefix
   * stripped. `properties.Constraints.Base Offset` under prefix `properties`
   * becomes `{ Constraints: { 'Base Offset': … } }`.
   */
  nested(key, prefix) {
    const root = {};
    const values = this.byKey.get(key);
    if (!values) return root;
    const head = prefix ? `${prefix}.` : "";
    for (const [path, value] of values) {
      if (head && !path.startsWith(head)) continue;
      const parts = path.slice(head.length).split(".");
      let cursor = root;
      for (const part of parts.slice(0, -1)) {
        const child = cursor[part];
        if (child && typeof child === "object" && !Array.isArray(child)) {
          cursor = child;
        } else {
          const created = {};
          cursor[part] = created;
          cursor = created;
        }
      }
      cursor[parts[parts.length - 1]] = value;
    }
    return root;
  }
  /** The first value any key carries at `path` — used to find the model's units. */
  firstValueOf(path) {
    for (const values of this.byKey.values()) {
      const value = values.get(path);
      if (value !== void 0) return value;
    }
    return void 0;
  }
};
function coalesce(row) {
  if (typeof row.value_boolean === "boolean") return row.value_boolean;
  if (typeof row.value_double === "number") return row.value_double;
  return asString(row.value_string);
}
function mergeProperties(typeLevel, instance) {
  const merged = { ...typeLevel };
  overlay(merged, instance);
  return merged;
}
function overlay(target, source) {
  for (const [key, value] of Object.entries(source)) {
    const existing = target[key];
    if (isPlainObject(value) && isPlainObject(existing)) {
      const clone = { ...existing };
      overlay(clone, value);
      target[key] = clone;
    } else {
      target[key] = value;
    }
  }
}
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
async function readBundle(downloaded) {
  const table = async (name) => {
    const buffer = downloaded.tables.get(name);
    return buffer ? await readParquet(buffer) : void 0;
  };
  const [objects, paths, eav, typeEav, objectType, model, nodes, relations, meta] = await Promise.all([
    table("objects"),
    table("paths"),
    table("eav"),
    table("type_eav"),
    table("object_type"),
    table("model"),
    table("nodes"),
    table("relations"),
    table("meta")
  ]);
  if (!objects || !paths || !nodes || !relations) {
    throw new Error("bundle is missing a required table (objects, paths, nodes, relations)");
  }
  const properties = PropertyTable.load(eav, paths, "object_index");
  const objectAppIds = readObjectAppIds(objects);
  const metaRow = meta?.[0];
  return {
    objectAppIds,
    objectKeyByAppId: new Map([...objectAppIds].map(([key, appId]) => [appId, key])),
    properties,
    typeProperties: PropertyTable.load(typeEav, paths, "type_index"),
    typeIndexByObject: readTypeIndex(objectType),
    nodes: readNodes(nodes),
    relations: readRelations(relations),
    units: properties.firstValueOf("units") ?? "",
    modelProperties: readModelProperties(model),
    geometries: await readGeometries(downloaded.geometryShards),
    schemaVersion: metaRow ? asString(metaRow.schema_version) : void 0,
    producedBy: metaRow ? asString(metaRow.produced_by) : void 0
  };
}
function readObjectAppIds(rows) {
  const result = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const key = intAt(row, "object_index");
    result.set(key, asString(row.application_id) ?? String(key));
  }
  return result;
}
function readTypeIndex(rows) {
  const result = /* @__PURE__ */ new Map();
  for (const row of rows ?? []) {
    result.set(intAt(row, "object_index"), intAt(row, "type_index"));
  }
  return result;
}
function readNodes(rows) {
  const result = /* @__PURE__ */ new Map();
  for (const row of rows) {
    result.set(intAt(row, "id"), {
      kind: intAt(row, "kind"),
      name: asString(row.name),
      defRef: asInt(row.def_ref),
      transform: asString(row.transform),
      units: asString(row.units),
      argb: asInt(row.argb),
      opacity: asInt(row.opacity),
      metalness: asInt(row.metalness),
      roughness: asInt(row.roughness),
      emissive: asInt(row.emissive),
      ior: asInt(row.ior)
    });
  }
  return result;
}
function push(map, key, value) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
function readRelations(rows) {
  const r = {
    displayByObject: /* @__PURE__ */ new Map(),
    objectByGeometry: /* @__PURE__ */ new Map(),
    definesByDefinition: /* @__PURE__ */ new Map(),
    definesInstanceByDefinition: /* @__PURE__ */ new Map(),
    displayInstanceEdges: [],
    materialByGeometry: /* @__PURE__ */ new Map(),
    materialByObject: /* @__PURE__ */ new Map(),
    materialByNode: /* @__PURE__ */ new Map(),
    colorByGeometry: /* @__PURE__ */ new Map(),
    colorByObject: /* @__PURE__ */ new Map(),
    colorByNode: /* @__PURE__ */ new Map(),
    collectionByObject: /* @__PURE__ */ new Map(),
    unknownRels: /* @__PURE__ */ new Set()
  };
  for (const row of rows) {
    const edge = {
      rel: intAt(row, "rel"),
      src: intAt(row, "src"),
      dst: intAt(row, "dst"),
      ord: intAt(row, "ord")
    };
    switch (edge.rel) {
      case Rel.DISPLAY: {
        const list = r.displayByObject.get(edge.src);
        if (list) list.push(edge);
        else r.displayByObject.set(edge.src, [edge]);
        r.objectByGeometry.set(edge.dst, edge.src);
        break;
      }
      case Rel.DEFINES:
        push(r.definesByDefinition, edge.src, edge.dst);
        break;
      case Rel.DEFINES_INSTANCE:
        push(r.definesInstanceByDefinition, edge.src, edge.dst);
        break;
      case Rel.DISPLAY_INSTANCE:
        r.displayInstanceEdges.push(edge);
        break;
      // HAS_MATERIAL and HAS_COLOR start from a geometry or an object, and `ord`
      // says which. Read it before resolving the source key.
      case Rel.HAS_MATERIAL:
        if (edge.ord !== 1) r.materialByGeometry.set(edge.src, edge.dst);
        break;
      case Rel.HAS_COLOR:
        if (edge.ord !== 1) r.colorByGeometry.set(edge.src, edge.dst);
        break;
      case Rel.OBJECT_HAS_MATERIAL:
        r.materialByObject.set(edge.src, edge.dst);
        break;
      case Rel.OBJECT_HAS_COLOR:
        r.colorByObject.set(edge.src, edge.dst);
        break;
      case Rel.NODE_HAS_MATERIAL:
        r.materialByNode.set(edge.src, edge.dst);
        break;
      case Rel.NODE_HAS_COLOR:
        r.colorByNode.set(edge.src, edge.dst);
        break;
      case Rel.IN_COLLECTION:
        r.collectionByObject.set(edge.src, edge.dst);
        break;
      // Carried by the bundle, and read by a consumer that does more than render.
      // Listed so they are not reported as vocabulary this reader does not know.
      case Rel.SOLID:
      case Rel.CENTERLINE:
      case Rel.DEFINES_MEMBER:
      case Rel.PLACES:
      case Rel.IN_MODEL:
      case Rel.ON_LEVEL:
      case Rel.IN_ROOM:
      case Rel.IN_GROUP:
      case Rel.IN_SYSTEM:
      case Rel.IN_ASSEMBLY:
      case Rel.SUBELEMENT:
      case Rel.CONNECTS_TO:
      case Rel.HOSTED_ON:
      case Rel.BOUNDS:
        break;
      default:
        r.unknownRels.add(edge.rel);
    }
  }
  for (const list of r.displayByObject.values()) list.sort((a, b) => a.ord - b.ord);
  return r;
}
function readModelProperties(rows) {
  const result = /* @__PURE__ */ new Map();
  for (const row of rows ?? []) {
    const path = asString(row.path);
    if (!path) continue;
    const value = coalesce(row);
    if (value !== void 0) result.set(path, value);
  }
  return result;
}
async function readGeometries(shards) {
  const result = /* @__PURE__ */ new Map();
  for (const shard of shards) {
    for (const row of await readParquetBinary(shard)) {
      const content = asBytes(row.content);
      if (!content) continue;
      result.set(intAt(row, "geometryIndex"), { content, type: bytesAsString(row.type) });
    }
  }
  return result;
}
function parseTransform(transform) {
  if (!transform) return void 0;
  const values = transform.split(",").map((part) => Number(part.trim()));
  if (values.length !== 16 || values.some((v) => Number.isNaN(v))) return void 0;
  return values;
}

// src/bridge/projection.ts
var SpeckleType = {
  Collection: "Speckle.Core.Models.Collections.Collection",
  DataObject: "Objects.Data.DataObject",
  RenderMaterial: "Objects.Other.RenderMaterial",
  RenderMaterialProxy: "Objects.Other.RenderMaterialProxy",
  ColorProxy: "Speckle.Core.Models.Proxies.ColorProxy",
  InstanceProxy: "Speckle.Core.Models.Instances.InstanceProxy",
  InstanceDefinitionProxy: "Speckle.Core.Models.Instances.InstanceDefinitionProxy"
};
var IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function projectBundle(bundle, options = {}) {
  const report = { skipped: /* @__PURE__ */ new Map() };
  const relations = bundle.relations;
  const { root, collectionByNode } = collectionTree(bundle);
  const materials = materialProxies(bundle);
  const placementsByObject = /* @__PURE__ */ new Map();
  for (const edge of relations.displayInstanceEdges) {
    const list = placementsByObject.get(edge.src);
    if (list) list.push(edge.dst);
    else placementsByObject.set(edge.src, [edge.dst]);
  }
  for (const [objectKey, appId] of [...bundle.objectAppIds].sort((a, b) => a[0] - b[0])) {
    const collectionKey = relations.collectionByObject.get(objectKey);
    const host = collectionKey === void 0 ? root : collectionByNode.get(collectionKey) ?? root;
    const elements = host.elements;
    const placements = placementsByObject.get(objectKey);
    if (placements?.length) {
      placements.forEach((instanceKey, index) => {
        const instance = bundle.nodes.get(instanceKey);
        if (!instance) return;
        const placementId = index === 0 ? appId : `${appId}-instance-${index}`;
        elements.push(instanceProxy(placementId, instance));
      });
      continue;
    }
    const object = geometryObject(bundle, objectKey, appId, report, options);
    if (object) elements.push(object);
  }
  attachMaterials(bundle, materials, root);
  attachColors(bundle, root);
  attachInstanceDefinitions(bundle, root, report);
  if (options.referencePoint) {
    const transform = referencePointTransform(bundle);
    if (transform) root.referencePointTransform = transform;
  }
  root.units = bundle.units;
  root.version = 4;
  return { root, report };
}
function collectionTree(bundle) {
  const root = {
    id: "bundle-root",
    applicationId: "bundle-root",
    speckle_type: SpeckleType.Collection,
    name: "Received model",
    elements: []
  };
  const collectionByNode = /* @__PURE__ */ new Map();
  for (const [key, node] of bundle.nodes) {
    if (node.kind !== NodeKind.CONTAINER) continue;
    const id = `coll-${key}`;
    collectionByNode.set(key, {
      id,
      applicationId: id,
      speckle_type: SpeckleType.Collection,
      name: node.name ?? "Layer",
      elements: []
    });
  }
  for (const [key, collection] of collectionByNode) {
    const parentKey = bundle.nodes.get(key)?.defRef;
    const parent = parentKey === void 0 ? void 0 : collectionByNode.get(parentKey);
    (parent ?? root).elements.push(collection);
  }
  return { root, collectionByNode };
}
function materialProxies(bundle) {
  const proxies = /* @__PURE__ */ new Map();
  for (const [key, node] of bundle.nodes) {
    if (node.kind !== NodeKind.MATERIAL) continue;
    const id = `mat-${key}`;
    proxies.set(key, {
      id,
      applicationId: id,
      speckle_type: SpeckleType.RenderMaterialProxy,
      value: {
        id: `${id}-value`,
        applicationId: id,
        speckle_type: SpeckleType.RenderMaterial,
        name: node.name ?? "material",
        diffuse: node.argb ?? -1,
        opacity: node.opacity ?? 1,
        metalness: node.metalness ?? 0,
        roughness: node.roughness ?? 1,
        emissive: node.emissive ?? 0
      },
      objects: []
    });
  }
  return proxies;
}
function attachMaterials(bundle, materials, root) {
  const relations = bundle.relations;
  const materialByObjectKey = /* @__PURE__ */ new Map();
  for (const [objectKey, containerKey] of relations.collectionByObject) {
    const fromNode = relations.materialByNode.get(containerKey);
    if (fromNode !== void 0) materialByObjectKey.set(objectKey, fromNode);
  }
  for (const [objectKey, materialKey] of relations.materialByObject) {
    materialByObjectKey.set(objectKey, materialKey);
  }
  for (const [geometryKey, materialKey] of relations.materialByGeometry) {
    const objectKey = relations.objectByGeometry.get(geometryKey);
    if (objectKey !== void 0) materialByObjectKey.set(objectKey, materialKey);
  }
  for (const [objectKey, materialKey] of materialByObjectKey) {
    const proxy = materials.get(materialKey);
    const appId = bundle.objectAppIds.get(objectKey);
    if (!proxy || !appId) continue;
    const targets = proxy.objects;
    if (!targets.includes(appId)) targets.push(appId);
  }
  const used = [...materials.values()].filter((p) => p.objects.length > 0);
  if (used.length) root.renderMaterialProxies = used;
}
function attachColors(bundle, root) {
  const relations = bundle.relations;
  const colorByObjectKey = /* @__PURE__ */ new Map();
  for (const [objectKey, containerKey] of relations.collectionByObject) {
    const fromNode = relations.colorByNode.get(containerKey);
    if (fromNode !== void 0) colorByObjectKey.set(objectKey, fromNode);
  }
  for (const [geometryKey, colorKey] of relations.colorByGeometry) {
    const objectKey = relations.objectByGeometry.get(geometryKey);
    if (objectKey !== void 0) colorByObjectKey.set(objectKey, colorKey);
  }
  for (const [objectKey, colorKey] of relations.colorByObject) {
    colorByObjectKey.set(objectKey, colorKey);
  }
  const targetsByColor = /* @__PURE__ */ new Map();
  for (const [objectKey, colorKey] of colorByObjectKey) {
    const appId = bundle.objectAppIds.get(objectKey);
    if (!appId) continue;
    const targets = targetsByColor.get(colorKey);
    if (targets) {
      if (!targets.includes(appId)) targets.push(appId);
    } else {
      targetsByColor.set(colorKey, [appId]);
    }
  }
  const proxies = [];
  for (const [colorKey, targets] of targetsByColor) {
    const node = bundle.nodes.get(colorKey);
    if (node?.argb === void 0) continue;
    const id = `color-${colorKey}`;
    proxies.push({
      id,
      applicationId: id,
      speckle_type: SpeckleType.ColorProxy,
      value: node.argb,
      name: node.name ?? id,
      objects: targets
    });
  }
  if (proxies.length) root.colorProxies = proxies;
}
function instanceProxy(appId, instance) {
  return {
    id: appId,
    applicationId: appId,
    speckle_type: SpeckleType.InstanceProxy,
    definitionId: `def-${instance.defRef ?? -1}`,
    transform: parseTransform(instance.transform) ?? [...IDENTITY],
    maxDepth: 0,
    units: instance.units ?? "none"
  };
}
function attachInstanceDefinitions(bundle, root, report) {
  const relations = bundle.relations;
  const depthByDefinition = definitionDepths(bundle);
  const proxies = [];
  for (const [definitionKey, node] of bundle.nodes) {
    if (node.kind !== NodeKind.DEFINITION) continue;
    const members = [];
    for (const geometryKey of relations.definesByDefinition.get(definitionKey) ?? []) {
      const objectKey = relations.objectByGeometry.get(geometryKey);
      const appId = objectKey === void 0 ? void 0 : bundle.objectAppIds.get(objectKey);
      if (appId) {
        if (!members.includes(appId)) members.push(appId);
        continue;
      }
      const geometry = bundle.geometries.get(geometryKey);
      const memberId = `def-geo-${geometryKey}`;
      if (!geometry || members.includes(memberId)) continue;
      const decoded = sgeoToSpeckle(geometry.content, `${memberId}-geo`, report);
      if (!decoded) continue;
      root.elements.push({
        id: memberId,
        applicationId: memberId,
        speckle_type: SpeckleType.DataObject,
        name: "geometry",
        displayValue: [decoded],
        properties: {}
      });
      members.push(memberId);
    }
    for (const instanceKey of relations.definesInstanceByDefinition.get(definitionKey) ?? []) {
      const instance = bundle.nodes.get(instanceKey);
      if (!instance) continue;
      const nestedId = `nested-inst-${instanceKey}`;
      root.elements.push(instanceProxy(nestedId, instance));
      if (!members.includes(nestedId)) members.push(nestedId);
    }
    const id = `def-${definitionKey}`;
    proxies.push({
      id,
      applicationId: id,
      speckle_type: SpeckleType.InstanceDefinitionProxy,
      name: node.name ?? `Definition ${definitionKey}`,
      objects: members,
      maxDepth: depthByDefinition.get(definitionKey) ?? 0
    });
  }
  if (proxies.length) root.instanceDefinitionProxies = proxies;
}
function definitionDepths(bundle) {
  const depth = /* @__PURE__ */ new Map();
  const nested = bundle.relations.definesInstanceByDefinition;
  const propagate = (definitionKey, d, onStack) => {
    if (onStack.has(definitionKey)) return;
    onStack.add(definitionKey);
    if ((depth.get(definitionKey) ?? -1) < d) {
      depth.set(definitionKey, d);
      for (const instanceKey of nested.get(definitionKey) ?? []) {
        const instance = bundle.nodes.get(instanceKey);
        if (instance?.defRef !== void 0) propagate(instance.defRef, d + 1, onStack);
      }
    }
    onStack.delete(definitionKey);
  };
  for (const edge of bundle.relations.displayInstanceEdges) {
    const instance = bundle.nodes.get(edge.dst);
    if (instance?.defRef !== void 0) propagate(instance.defRef, 0, /* @__PURE__ */ new Set());
  }
  return depth;
}
function geometryObject(bundle, objectKey, appId, report, options) {
  const displays = [];
  for (const edge of bundle.relations.displayByObject.get(objectKey) ?? []) {
    const geometry = bundle.geometries.get(edge.dst);
    if (!geometry) continue;
    const decoded = sgeoToSpeckle(geometry.content, `${appId}-geo-${edge.dst}`, report);
    if (decoded) displays.push(decoded);
  }
  if (!displays.length) return void 0;
  let properties = {};
  if (options.properties) {
    const typeKey = bundle.typeIndexByObject.get(objectKey);
    const typeLevel = typeKey === void 0 ? {} : bundle.typeProperties.nested(typeKey, "properties");
    properties = mergeProperties(typeLevel, bundle.properties.nested(objectKey, "properties"));
  }
  return {
    id: appId,
    applicationId: appId,
    speckle_type: SpeckleType.DataObject,
    name: bundle.properties.getString(objectKey, "name") ?? appId,
    displayValue: displays,
    properties
  };
}
var TO_FEET = {
  mm: 1 / 304.8,
  cm: 1 / 30.48,
  m: 1 / 0.3048,
  km: 1e3 / 0.3048,
  in: 1 / 12,
  ft: 1,
  yd: 3,
  mi: 5280
};
function referencePointTransform(bundle) {
  if (bundle.modelProperties.get("modelPlacement.appliedToGeometry") !== true) {
    return void 0;
  }
  const raw = bundle.modelProperties.get("modelPlacement.transform");
  const d = parseTransform(typeof raw === "string" ? raw : void 0);
  if (!d) return void 0;
  const units = String(bundle.modelProperties.get("modelPlacement.units") ?? bundle.units);
  const toFeet = TO_FEET[units] ?? 1;
  const tx = d[3] * toFeet;
  const ty = d[7] * toFeet;
  const tz = d[11] * toFeet;
  return {
    transform: [
      d[0],
      d[1],
      d[2],
      0,
      d[4],
      d[5],
      d[6],
      0,
      d[8],
      d[9],
      d[10],
      0,
      -(d[0] * tx + d[4] * ty + d[8] * tz),
      -(d[1] * tx + d[5] * ty + d[9] * tz),
      -(d[2] * tx + d[6] * ty + d[10] * tz),
      1
    ]
  };
}
function sgeoToSpeckle(content, id, report) {
  let decoded;
  try {
    decoded = decodeSgeo(content);
  } catch (error) {
    tally(report, `decode error: ${error.message}`);
    return void 0;
  }
  switch (decoded.kind) {
    case "mesh":
      return {
        id,
        applicationId: id,
        speckle_type: "Objects.Geometry.Mesh",
        units: decoded.units,
        vertices: Array.from(decoded.vertices),
        faces: Array.from(decoded.faces),
        ...decoded.colors ? { colors: Array.from(decoded.colors) } : {}
      };
    case "line":
      return {
        id,
        applicationId: id,
        speckle_type: "Objects.Geometry.Line",
        units: decoded.units,
        start: point(decoded.start, decoded.units, `${id}-start`),
        end: point(decoded.end, decoded.units, `${id}-end`)
      };
    case "polyline":
      return {
        id,
        applicationId: id,
        speckle_type: "Objects.Geometry.Polyline",
        units: decoded.units,
        value: Array.from(decoded.value),
        closed: decoded.closed
      };
    case "text":
      tally(report, "text");
      return void 0;
    default:
      tally(report, SgeoPrimitiveType[decoded.header.primitiveType] ?? "unknown");
      return void 0;
  }
}
function point([x, y, z], units, id) {
  return { id, speckle_type: "Objects.Geometry.Point", units, x, y, z };
}
function tally(report, key) {
  report.skipped.set(key, (report.skipped.get(key) ?? 0) + 1);
}

// src/bridge/bundleLoader.ts
var BundleLoader = class extends SpeckleLoader {
  constructor(targetTree, resource, root) {
    super(targetTree, resource, void 0, void 0, root);
  }
  initObjectLoader(_resource, _authToken, _enableCaching, resourceData) {
    const root = resourceData;
    if (!root) throw new Error("BundleLoader was constructed without a projected root");
    return ObjectLoader2Factory.createFromObjects([root]);
  }
};
async function loadBundleVersion(params) {
  const { tree, ref, token } = params;
  const version = await fetchVersionRecord(ref, token);
  if (!isBundleVersion(version)) {
    throw new Error(
      `version ${version.id} is not a bundle (schemaVersion ${String(version.schemaVersion)}); use your existing loader`
    );
  }
  const files = await listArtifacts(ref, token);
  const resource = `${ref.serverUrl}/projects/${ref.projectId}/models/${ref.modelId}@${ref.versionId}`;
  return await loadBundleFiles({ ...params, files, resource });
}
async function loadBundleFiles(params) {
  const downloaded = await downloadBundle(params.files, {
    includeGeometry: params.includeGeometry ?? true
  });
  const bundle = await readBundle(downloaded);
  const { root, report } = projectBundle(bundle, params.projection);
  return {
    loader: new BundleLoader(params.tree, params.resource, root),
    report,
    unknownRelations: [...bundle.relations.unknownRels],
    bundle
  };
}
export {
  BundleLoader,
  loadBundleFiles,
  loadBundleVersion
};
