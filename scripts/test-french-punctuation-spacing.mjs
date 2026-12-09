// French puts a space before ? ! : ; and a browser may wrap the line there,
// leaving the mark alone on its own line of a phone screen. Every French string
// of the guest dictionary therefore writes that space as a non-breaking one
// ( ). This reads the source, so strings built by a function are covered
// without calling it.
//
// Exempt: `chat.suggestions`. A tapped suggestion becomes the body of a message,
// so it stays what a guest would type.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const EXEMPT = new Set(['chat.suggestions']);
const BREAKABLE = /[ \t]([?!:;])/;

export function breakableFrenchPunctuation(source) {
  const file = ts.createSourceFile('strings.ts', source, ts.ScriptTarget.Latest, true);
  const found = [];
  let seen = false;

  function texts(node, path) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) check(node.text, path);
    else if (ts.isTemplateExpression(node)) {
      check(node.head.text, path);
      for (const span of node.templateSpans) {
        texts(span.expression, path);
        check(span.literal.text, path);
      }
    } else ts.forEachChild(node, (child) => walk(child, path));
  }
  function check(text, path) {
    const hit = text.match(BREAKABLE);
    if (hit) found.push({ path, text, mark: hit[1] });
  }
  function walk(node, path) {
    if (ts.isPropertyAssignment(node)) {
      const name = node.name.getText(file).replace(/^["']|["']$/g, '');
      const next = path ? `${path}.${name}` : name;
      if (!EXEMPT.has(next)) texts(node.initializer, next);
      return;
    }
    texts(node, path);
  }
  function find(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === 't' && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
      for (const locale of node.initializer.properties) {
        if (ts.isPropertyAssignment(locale) && locale.name.getText(file) === 'fr') {
          seen = true;
          ts.forEachChild(locale.initializer, (child) => walk(child, ''));
        }
      }
      return;
    }
    ts.forEachChild(node, find);
  }
  find(file);
  assert.ok(seen, 'the French dictionary `t.fr` was not found in the source');
  return found;
}

// The check itself: it reports a plain space, in a string and in a template
// built by a function, and accepts the non-breaking one and a ternary.
const sample = (body) => `export const t = { en: { a: "Ready ?" }, fr: { room: { ${body} }, chat: { suggestions: ["On y va ?"] } } };`;
assert.deepEqual(
  breakableFrenchPunctuation(sample('title: "Quitter la soirée ?"')).map((hit) => hit.path),
  ['room.title'],
);
assert.deepEqual(
  breakableFrenchPunctuation(sample('block: (name) => `Bloquer ${name} ?`, help: "Facultatif : un mot"')).map((hit) => `${hit.path} ${hit.mark}`),
  ['room.block ?', 'room.help :'],
);
assert.deepEqual(
  breakableFrenchPunctuation(sample('title: "Quitter la soirée\\u00a0?", count: (n) => `${n} match${n === 1 ? "" : "s"}`')),
  [],
);

const hits = breakableFrenchPunctuation(readFileSync(new URL('../lib/strings.ts', import.meta.url), 'utf8'));
assert.deepEqual(
  hits.map((hit) => `fr.${hit.path}: write \\u00a0 before "${hit.mark}" in "${hit.text}"`),
  [],
  'French strings with a breakable space before ? ! : ;',
);

console.log('French punctuation spacing checks passed.');
