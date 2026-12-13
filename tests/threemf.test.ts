import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { indexMesh, modelXml, threeMfFiles, toThreeMf } from '../src/export/threemf';
import { roundedRect } from '../src/geometry/polygon';
import { Mesh } from '../src/geometry/solid';
import { buildLabel } from '../src/model/build';
import { defaultSpec, sanitizeSpec, type LabelSpec } from '../src/model/spec';
import { loadFont } from './helpers';

const font = loadFont('poppins');
const options = { title: 'Salt & <Pepper>', application: 'Test "App"', colours: { plate: '#333b41', text: '#f26a1b' } };
const build = (patch: (s: LabelSpec) => void = () => {}) => {
  const spec = defaultSpec();
  patch(spec);
  return buildLabel(sanitizeSpec(spec), font);
};

/** Pulls each mesh object out of the model XML as plain numbers. */
function parseObjects(xml: string) {
  return [...xml.matchAll(/<object id="(\d+)" type="model" name="([^"]*)" pid="(\d+)" pindex="(\d+)">([\s\S]*?)<\/object>/g)].map((m) => ({
    id: Number(m[1]),
    name: m[2],
    pindex: Number(m[4]),
    vertices: [...m[5].matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g)].map((v) => v.slice(1, 4).map(Number)),
    triangles: [...m[5].matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="1" p1="(\d+)"\/>/g)].map((t) => t.slice(1, 4).map(Number)),
    triangleColours: new Set([...m[5].matchAll(/<triangle [^>]*p1="(\d+)"\/>/g)].map((t) => Number(t[1]))),
  }));
}

/** Edges that are not matched by exactly one triangle running the other way. */
function unmatchedEdges(triangles: number[][]): number {
  const balance = new Map<string, number>();
  for (const [a, b, c] of triangles) {
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const key = p < q ? `${p}|${q}` : `${q}|${p}`;
      balance.set(key, (balance.get(key) ?? 0) + (p < q ? 1 : -1));
    }
  }
  return [...balance.values()].filter((v) => v !== 0).length;
}

describe('indexMesh', () => {
  it('shares vertices between triangles', () => {
    const box = new Mesh().prism({ outer: roundedRect(10, 6, 0), holes: [] }, 0, 2).toArray();
    const { vertices, indices } = indexMesh(box);
    expect(vertices.length / 3).toBe(8);
    expect(indices.length / 3).toBe(12);
    expect(Math.max(...indices)).toBe(7);
  });
  it('drops triangles that collapse when vertices merge, and never writes negative zero', () => {
    const tiny = new Float32Array([0, 0, 0, 1, 0, 0, 1, 0.000001, 0, -0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const { vertices, indices } = indexMesh(tiny);
    expect(indices).toEqual([0, 1, 2]);
    expect(vertices.some((v) => Object.is(v, -0))).toBe(false);
  });
});

describe('3MF model', () => {
  it('stores the plate and the text as two coloured parts of one object', () => {
    const xml = modelXml(build(), options);
    expect(xml).toContain('unit="millimeter"');
    expect(xml).toContain('xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"');
    expect(xml.match(/<m:color color="[^"]+"\/>/g)).toEqual(['<m:color color="#333B41FF"/>', '<m:color color="#F26A1BFF"/>']);
    const objects = parseObjects(xml);
    expect(objects.map((o) => [o.name, o.pindex])).toEqual([['Base', 0], ['Text', 1]]);
    // Every triangle repeats its part's colour, for readers that ignore the object-level one.
    expect(objects.map((o) => [...o.triangleColours])).toEqual([[0], [1]]);
    expect(xml.match(/<component objectid="(\d+)"\/>/g)).toEqual(['<component objectid="2"/>', '<component objectid="3"/>']);
    expect(xml.match(/<item objectid="\d+"\/>/g)).toEqual(['<item objectid="4"/>']);
  });
  it('writes closed meshes with valid indices, in every text style', () => {
    for (const mode of ['raised', 'inlay', 'engraved'] as const) {
      const model = build((s) => { s.text.mode = mode; s.hole.enabled = true; s.border.enabled = true; });
      const objects = parseObjects(modelXml(model, options));
      expect(objects).toHaveLength(mode === 'engraved' ? 1 : 2);
      for (const object of objects) {
        expect(object.triangles.length, `${mode} ${object.name}`).toBeGreaterThan(10);
        expect(Math.max(...object.triangles.flat())).toBeLessThan(object.vertices.length);
        expect(object.vertices.flat().every(Number.isFinite)).toBe(true);
        expect(unmatchedEdges(object.triangles), `${mode} ${object.name}`).toBe(0);
      }
    }
  });
  it('keeps the model in millimetres at its real size', () => {
    const plate = parseObjects(modelXml(build(), options))[0];
    const xs = plate.vertices.map((v) => v[0]);
    const zs = plate.vertices.map((v) => v[2]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(60, 3);
    expect([Math.min(...zs), Math.max(...zs)]).toEqual([0, 3]);
  });
  it('assigns the text colour to the raised border when matchTextColour is enabled', () => {
    const model = build((s) => { s.text.mode = 'engraved'; s.border.enabled = true; s.border.matchTextColour = true; });
    const xml = modelXml(model, options);
    const objects = parseObjects(xml);
    expect(objects.map((o) => [o.name, o.pindex])).toEqual([['Base', 0], ['Text', 1]]);
    expect(xml.match(/<m:color color="[^"]+"\/>/g)).toEqual(['<m:color color="#333B41FF"/>', '<m:color color="#F26A1BFF"/>']);
    for (const object of objects) {
      expect(unmatchedEdges(object.triangles), object.name).toBe(0);
    }
  });
  it('escapes names and falls back to grey for a bad colour', () => {
    const xml = modelXml(build(), { ...options, colours: { plate: 'red', text: '#f26a1b' } });
    expect(xml).toContain('<metadata name="Title">Salt &amp; &lt;Pepper&gt;</metadata>');
    expect(xml).toContain('<metadata name="Application">Test &quot;App&quot;</metadata>');
    expect(xml).toContain('<m:color color="#808080FF"/>');
    expect(xml).not.toMatch(/name="[^"]*[<&](?!amp;|lt;|gt;|quot;)/);
  });
});

describe('3MF package', () => {
  it('lists the content types first and points at the model', () => {
    const files = threeMfFiles(build(), options);
    expect(files.map(([path]) => path)).toEqual(['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model']);
    expect(files[0][1]).toContain('Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"');
    expect(files[1][1]).toContain('Target="/3D/3dmodel.model"');
  });
  it('is a ZIP that unpacks to the same files', async () => {
    const data = await toThreeMf(build(), options);
    expect(String.fromCharCode(data[0], data[1])).toBe('PK');
    const zip = await JSZip.loadAsync(data);
    expect(Object.keys(zip.files)).toEqual(['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model']);
    expect(await zip.file('3D/3dmodel.model')!.async('string')).toBe(modelXml(build(), options));
  });
});
