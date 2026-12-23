import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseSync } from 'vite';
import { describe, expect, it } from 'vitest';

/**
 * Two rules about where words may live, checked against the source itself.
 *
 * 1. The interface holds no text of its own: every word a visitor reads comes
 *    from a language file, so a translated screen has nothing left in English.
 * 2. The code the backend also builds never reaches the translations, because
 *    the backend has none.
 */
const UI_FILES = ['src/App.tsx', ...readdirSync('src/ui').filter((f) => f.endsWith('.tsx')).map((f) => `src/ui/${f}`)].sort();

/** Attributes whose values are never read by a person. */
const SILENT_ATTRIBUTES = new Set([
  'className', 'd', 'viewBox', 'style', 'rel', 'preserveAspectRatio', 'accept', 'autoComplete', 'transform', 'points', 'key', 'id',
  'htmlFor', 'href', 'src', 'type', 'role', 'target', 'inputMode', 'referrerPolicy', 'fill', 'stroke', 'i18nKey', 'lang', 'hrefLang',
  'aria-haspopup', 'aria-current', 'fillRule', 'textAnchor', 'collapseGroup',
]);
/** Strings that are not language: keyboard keys and the like. */
const NOT_WORDS = new Set(['Enter', 'Escape', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab']);

const isKey = (text: string) => /^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9_-]+)+$/.test(text);
/** Prose: a capitalised word, or two words side by side. */
const looksLikeWords = (text: string) => /(^|[^A-Za-z])[A-Z][a-z]{2,}/.test(text) || /\p{L}{2,}\s+\p{L}{2,}/u.test(text);

interface Node {
  type: string;
  start: number;
  [key: string]: unknown;
}

function calleeName(node: Node): string {
  if (node.type === 'Identifier') return String(node.name);
  if (node.type === 'MemberExpression') return `${calleeName(node.object as Node)}.${calleeName(node.property as Node)}`;
  return '';
}

/** Every piece of text in a file that a visitor would read and that did not come from a language file. */
function hardCodedText(file: string): string[] {
  const code = readFileSync(file, 'utf8');
  const { program, errors } = parseSync(file, code);
  if (errors.length) throw new Error(`${file} could not be read: ${errors[0].message}`);
  const found: string[] = [];
  const report = (node: Node, text: string) => {
    const line = code.slice(0, node.start).split('\n').length;
    found.push(`${file}:${line}  ${text.trim().replace(/\s+/g, ' ').slice(0, 70)}`);
  };
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    const node = value as Node;
    if (typeof node.type !== 'string') return;
    switch (node.type) {
      case 'ImportDeclaration':
      case 'ImportExpression':
      case 'TSTypeAliasDeclaration':
      case 'TSInterfaceDeclaration':
        return;
      case 'JSXAttribute': {
        const name = (node.name as Node).name as string;
        if (SILENT_ATTRIBUTES.has(name)) return;
        break;
      }
      case 'CallExpression': {
        // Analytics events and logs are for us, not for the visitor.
        if (calleeName(node.callee as Node).startsWith('posthog.')) return;
        break;
      }
      case 'JSXText': {
        if (/\p{L}/u.test(node.value as string)) report(node, node.value as string);
        return;
      }
      case 'Literal': {
        const text = node.value;
        if (typeof text === 'string' && !isKey(text) && !NOT_WORDS.has(text) && looksLikeWords(text)) report(node, text);
        return;
      }
      case 'TemplateElement': {
        const text = (node.value as { cooked: string }).cooked ?? '';
        if (looksLikeWords(text)) report(node, text);
        return;
      }
    }
    for (const key of Object.keys(node)) if (key !== 'type') visit(node[key]);
  };
  visit(program);
  return found;
}

/** The modules the backend builds from source, as the plan lists them. */
const SHARED_ROOTS = ['src/brand.ts', 'src/fonts/catalog.ts', 'src/fonts/typeface.ts', 'src/geometry', 'src/model', 'src/shapes', 'src/export', 'src/viewer'];

function sourceFiles(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).flatMap((name) => sourceFiles(join(path, name))).filter((f) => /\.tsx?$/.test(f));
}

/**
 * Everything a file refers to, `import type` included. A type import is erased
 * when the app is built, but the backend type-checks these files with its own
 * settings, and a type checker follows every import to the end.
 */
function importsOf(file: string): string[] {
  const code = readFileSync(file, 'utf8');
  return [...code.matchAll(/^\s*(?:import|export)\s+[^'"]*?from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/gm)].map((m) => m[1] ?? m[2] ?? m[3]);
}

function resolveLocal(from: string, specifier: string): string | null {
  const base = resolve(dirname(from), specifier.replace(/\?.*$/, ''));
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

describe('where words live', () => {
  it('keeps every word of the interface in the language files', () => {
    expect(UI_FILES.length).toBeGreaterThan(8);
    expect(UI_FILES.flatMap(hardCodedText)).toEqual([]);
  });

  it('shows the product copy that has translations from the language files, not from the brand config', () => {
    // The tagline, description and title are sentences, so each language has its own; only the name is the same everywhere.
    const offenders = UI_FILES.filter((file) => /(?<!['"`])\bbrand\.(tagline|description|title)\b/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('keeps translations out of the code the backend builds', () => {
    const seen = new Set<string>();
    const offenders: string[] = [];
    const follow = (file: string, trail: string[]) => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const specifier of importsOf(file)) {
        if (/^(i18next|react-i18next)(\/|$)/.test(specifier)) offenders.push(`${[...trail, file].join(' -> ')} imports ${specifier}`);
        if (!specifier.startsWith('.')) continue;
        const target = resolveLocal(file, specifier);
        if (!target || !/\.tsx?$/.test(target)) continue;
        if (target.includes(`${join('src', 'i18n')}/`)) offenders.push(`${[...trail, file].join(' -> ')} imports ${specifier}`);
        else follow(target, [...trail, file]);
      }
    };
    for (const file of SHARED_ROOTS.flatMap(sourceFiles)) follow(resolve(file), []);
    expect(seen.size).toBeGreaterThan(20);
    expect(offenders.map((o) => o.replaceAll(`${process.cwd()}/`, ''))).toEqual([]);
  });
});
