import type { HoleAnchor, TextArea } from '../geometry/fit';
import type { Bounds, Circle, Polygon, Pt, Region } from '../geometry/polygon';
import type { HoleStyle } from '../model/spec';

/** One adjustable dimension of a shape. The UI builds its sliders from these. */
export interface ShapeParam {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  /** Whole numbers only (a count rather than a length). */
  integer?: boolean;
  /** Shown after the value. Defaults to "mm". */
  unit?: string;
}

export interface TextAreaContext {
  params: Record<string, number>;
  /** The printable face: the outline, moved inward by the border if there is one. */
  inner: Polygon;
  innerBounds: Bounds;
  /** The mounting hole plus a safety margin, if there is one. */
  hole: Circle | null;
  holeAnchor: HoleAnchor | null;
}

/** What a text-wrapping shape is given to work with. */
export interface WrapContext {
  params: Record<string, number>;
  /** Outer edges of the lettering, already laid out at its final size and position. */
  ink: Polygon[];
  /** Width of the raised border, or 0. The outline should leave room for it. */
  borderWidth: number;
  /** The mounting hole to make room for, if one is wanted. */
  hole: { anchor: HoleAnchor; r: number; /** material to leave around it */ rim: number } | null;
}

export interface WrapResult {
  outline: Polygon;
  /** Centre of the mounting hole, if the shape placed one. */
  hole: Pt | null;
}

/**
 * A label shape. To add one, create a file in src/shapes/library that exports
 * a ShapeDefinition and list it in src/shapes/registry.ts. Only `outline` is
 * required to do real work; everything else has a sensible default.
 */
export interface ShapeDefinition {
  id: string;
  name: string;
  /** 'custom' shapes are added while the app is running, from artwork that came from outside it. */
  group: 'basic' | 'geometric' | 'symbols' | 'artwork' | 'custom';
  params: ShapeParam[];
  /** Shown under the shape's name in the picker. */
  hint?: string;
  /** Outline in millimetres, centred on the origin, +y up. Winding does not matter. */
  outline(params: Record<string, number>): Polygon;
  /**
   * For shapes that take their outline from the text instead of having a
   * fixed one. Text is then set at exactly the requested size and the plate
   * is drawn around it. `outline` still supplies the picker icon and a
   * stand-in while there is no text.
   */
  wrap?(ctx: WrapContext): WrapResult | null;
  /**
   * Decoration that is part of the shape and is made together with the text:
   * same height, same mode, same colour. In the same coordinates as `outline`.
   * `thinnest` is the narrowest line in it, in mm, for a printability warning.
   */
  artwork?(params: Record<string, number>): { regions: Region[]; thinnest: number };
  /**
   * Where text goes. Return null to use the default, which is the largest
   * rectangle that fits inside the shape and clears the hole.
   */
  textArea?(ctx: TextAreaContext): TextArea | null;
  /** Edges a mounting hole can sit at; the first is the default. Empty = no hole. */
  holeAnchors: HoleAnchor[];
  /** Hole settings applied the first time this shape is picked, for shapes meant to hang. */
  defaultHole?: { enabled: boolean; style: HoleStyle };
  /** Default preview and 3MF colours for this shape when the user has not picked their own. */
  defaultColours?: { plate: string; text: string };
  /** Set false for shapes too thin or spiky for a border. */
  border?: boolean;
}
