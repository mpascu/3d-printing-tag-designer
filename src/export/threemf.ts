import type { LabelModel } from '../model/build';

/**
 * 3MF export. A 3MF file is a ZIP holding an XML description of the model.
 * Unlike STL it can keep the plate and the text as separate parts, each with
 * its own colour, which is what a multi-colour printer's slicer needs.
 */
export interface ThreeMfOptions {
  /** Name of the tag, shown by slicers in their object list. */
  title: string;
  /** Recorded as the application that made the file. */
  application: string;
  /** Six-digit hex colours for the two parts. */
  colours: { plate: string; text: string };
}

const PART_LABEL = { plate: 'Base', text: 'Text' } as const;
const GRID = 1e4; // vertices closer than 0.1 micron are the same vertex

/**
 * Turns a flat triangle list into shared vertices plus index triples, which
 * is how 3MF stores a mesh. Triangles that collapse to a line or point after
 * merging are dropped.
 */
export function indexMesh(triangles: Float32Array): { vertices: number[]; indices: number[] } {
  const ids = new Map<string, number>();
  const vertices: number[] = [];
  const indices: number[] = [];
  const idOf = (at: number): number => {
    const x = Math.round(triangles[at] * GRID);
    const y = Math.round(triangles[at + 1] * GRID);
    const z = Math.round(triangles[at + 2] * GRID);
    const key = `${x},${y},${z}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = vertices.length / 3;
      ids.set(key, id);
      // "+ 0" turns a negative zero into a plain zero.
      vertices.push(x / GRID + 0, y / GRID + 0, z / GRID + 0);
    }
    return id;
  };
  for (let t = 0; t < triangles.length; t += 9) {
    const a = idOf(t);
    const b = idOf(t + 3);
    const c = idOf(t + 6);
    if (a !== b && b !== c && a !== c) indices.push(a, b, c);
  }
  return { vertices, indices };
}

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Colours are written as #RRGGBBAA, fully opaque. Anything invalid falls back to a neutral grey. */
const colourValue = (hex: string) => `${/^#[0-9a-f]{6}$/i.test(hex) ? hex.toUpperCase() : '#808080'}FF`;

/**
 * The model part of a 3MF package: colours, one mesh per part, and the assembly.
 *
 * Colours use the Materials extension's colour group rather than the core
 * format's base materials. Bambu Studio only reads the former (checked against
 * version 2.6), and other readers that understand colour accept it too. Each
 * part names its colour on the object and again on every triangle, since
 * readers differ in which of the two they look at.
 */
export function modelXml(model: LabelModel, options: ThreeMfOptions): string {
  const COLOURS_ID = 1;
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">',
    ` <metadata name="Title">${escapeXml(options.title)}</metadata>`,
    ` <metadata name="Application">${escapeXml(options.application)}</metadata>`,
    ' <resources>',
    `  <m:colorgroup id="${COLOURS_ID}">`,
    ...model.bodies.map((body) => `   <m:color color="${colourValue(options.colours[body.name])}"/>`),
    '  </m:colorgroup>',
  ];

  const partIds: number[] = [];
  model.bodies.forEach((body, index) => {
    const id = COLOURS_ID + 1 + index;
    partIds.push(id);
    const { vertices, indices } = indexMesh(body.triangles);
    lines.push(`  <object id="${id}" type="model" name="${PART_LABEL[body.name]}" pid="${COLOURS_ID}" pindex="${index}">`, '   <mesh>', '    <vertices>');
    for (let v = 0; v < vertices.length; v += 3) lines.push(`     <vertex x="${vertices[v]}" y="${vertices[v + 1]}" z="${vertices[v + 2]}"/>`);
    lines.push('    </vertices>', '    <triangles>');
    for (let t = 0; t < indices.length; t += 3) {
      lines.push(`     <triangle v1="${indices[t]}" v2="${indices[t + 1]}" v3="${indices[t + 2]}" pid="${COLOURS_ID}" p1="${index}"/>`);
    }
    lines.push('    </triangles>', '   </mesh>', '  </object>');
  });

  // One object made of the parts, so a slicer keeps them aligned and lets each
  // be given its own filament.
  const assemblyId = COLOURS_ID + 1 + model.bodies.length;
  lines.push(
    `  <object id="${assemblyId}" type="model" name="${escapeXml(options.title)}">`,
    '   <components>',
    ...partIds.map((id) => `    <component objectid="${id}"/>`),
    '   </components>',
    '  </object>',
    ' </resources>',
    ' <build>',
    `  <item objectid="${assemblyId}"/>`,
    ' </build>',
    '</model>',
  );
  return lines.join('\n') + '\n';
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>
`;

const RELATIONSHIPS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`;

/** The files inside a 3MF package, in the order they should be stored. */
export function threeMfFiles(model: LabelModel, options: ThreeMfOptions): [path: string, content: string][] {
  return [
    ['[Content_Types].xml', CONTENT_TYPES],
    ['_rels/.rels', RELATIONSHIPS],
    ['3D/3dmodel.model', modelXml(model, options)],
  ];
}

/** A complete .3mf file. */
export async function toThreeMf(model: LabelModel, options: ThreeMfOptions): Promise<Uint8Array<ArrayBuffer>> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  // No separate folder entries: the package format only expects the files themselves.
  for (const [path, content] of threeMfFiles(model, options)) zip.file(path, content, { createFolders: false });
  const data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return data as Uint8Array<ArrayBuffer>;
}
