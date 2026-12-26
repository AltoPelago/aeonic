import { establishedProse } from './prose.js';
import { readFileSync } from 'node:fs';
import { record, shape } from './string-admission.js';

// Both providers expand the same ordered lexical fragments. Only structural
// validation happens here, so a WTC never needs an installed timezone database.
const source = JSON.parse(readFileSync(new URL('../resources/list/lexical.json', import.meta.url)));
const rules = Object.create(null);
for (const [key, pattern] of Object.entries(source)) {
  source[key] = pattern.replace(/\{([a-zA-Z]+)\}/g, (_, name) => '(?:' + source[name] + ')');
  rules[key] = new RegExp('^(?:' + source[key] + ')$', 'u');
}
const token = new RegExp(source.typeToken, 'uy');
const address = new RegExp('^(?:' + source.address + ')', 'u');
const bad = () => {
  throw 'invalid_operand';
};
const literal = new Set([
  'finiteNumber',
  'toggle',
  'infinity',
  'nan',
  'hex',
  'radix',
  'encoding',
  'symbol',
  'sep',
  'reference',
  'date',
  'time',
  'datetime',
  'wtc',
  'null',
]);
const reasons = ['none', 'notSet', 'notApplicable', 'tombstone'];

// Generic nesting uses a counter rather than the host call stack.
function datatype(text, qualifier = false) {
  if (typeof text !== 'string') bad();
  let depth = 0,
    state = 'name';
  for (let i = 0; i < text.length; ) {
    token.lastIndex = i;
    const t = token.exec(text)?.[0];
    if (!t) bad();
    i += t.length;
    if (t[0] === '/' || /^[ \t\r\n]/.test(t)) {
      if (qualifier || i === t.length || i === text.length) bad();
      continue;
    }
    if (state === 'name') {
      if (!rules.name.test(t)) bad();
      state = !qualifier && rules.nonGeneric.test(t) ? 'clarifier' : 'generic';
    } else if (state === 'arg') {
      if (!(rules.finiteNumber.test(t) || (qualifier ? rules.double : rules.quoted).test(t))) bad();
      state = 'close';
    } else if (state === 'close') {
      if (t === ',') state = 'arg';
      else if (t === ']') state = 'done';
      else bad();
    } else if (t === '<' && state === 'generic') {
      depth++;
      state = 'name';
    } else if (t === '[' && state !== 'done') state = 'arg';
    else if (t === '>' && depth) {
      depth--;
      state = qualifier ? 'generic' : 'clarifier';
    } else if ((depth && t === ',') || (!depth && qualifier && t === '|')) state = 'name';
    else bad();
  }
  if (depth || !['generic', 'clarifier', 'done'].includes(state)) bad();
}

function scalar(k, v, revised) {
  if (k === 'boolean') {
    if (typeof v !== 'boolean') bad();
    return;
  }
  if (typeof v !== 'string') bad();
  if (k === 'string' || (!revised && k === 'trimtick')) return;
  if (revised && k === 'prose' && establishedProse(v)) return;
  if (k === 'sansa') {
    const prefix = address.exec(v)?.[0];
    if (!prefix) bad();
    if (prefix !== v) {
      if (v[prefix.length] !== ':') bad();
      datatype(v.slice(prefix.length + 1), true);
    }
    return;
  }
  if (!literal.has(k)) bad();
  const match = rules[k].exec(v);
  if (!match) bad();
  if (k === 'null' && ['"', "'"].includes(v[1])) {
    const reason = v
      .slice(2, -1)
      .replace(/\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|([\s\S]))/gu, (_, a, b, c) =>
        c
          ? ({ n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }[c] ?? c)
          : String.fromCodePoint(parseInt(a || b, 16)),
      );
    if (!/[^ \t-\r]/.test(reason) || reasons.includes(reason)) bad();
  }
  if (['date', 'datetime', 'wtc'].includes(k)) {
    const [, year, month, day, zone] = match;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    if (+day > [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][+month]) bad();
    if (zone && zone.toLowerCase() === 'local' && zone !== 'local') bad();
  }
}

// Defer identity errors until every branch has passed syntax checks.
export function inspect(root, revised = false) {
  const pending = [root],
    ids = new Set();
  let duplicate = false,
    referencesPresent = false;
  function entries(rows) {
    if (!Array.isArray(rows)) bad();
    const keys = new Set();
    for (const row of rows) {
      if (!shape(row, ['key', 'value']) || typeof row.key !== 'string' || keys.has(row.key)) bad();
      if (row.value?.category === 'node' && row.value.tag !== row.key) bad();
      keys.add(row.key);
      pending.push(row.value);
    }
  }
  while (pending.length) {
    const x = pending.pop();
    if (!record(x) || typeof x.category !== 'string') bad();
    const keys = ['category'];
    if (Object.hasOwn(x, 'metadata')) {
      keys.push('metadata');
      const m = x.metadata;
      if (
        !record(m) ||
        !Object.keys(m).length ||
        Object.keys(m).some((k) => !['identity', 'datatype', 'attributes'].includes(k))
      )
        bad();
      if (Object.hasOwn(m, 'identity')) {
        if (typeof m.identity !== 'string' || !rules.identity.test(m.identity)) bad();
        if (ids.has(m.identity)) duplicate = true;
        ids.add(m.identity);
      }
      if (Object.hasOwn(m, 'attributes')) entries(m.attributes);
      if (Object.hasOwn(m, 'datatype')) datatype(m.datatype);
    }
    const k = x.category;
    if (k === 'object') {
      keys.push('entries');
      entries(x.entries);
    } else if (k === 'node' || k === 'list' || k === 'tuple') {
      if (k === 'node') {
        keys.push('tag');
        if (typeof x.tag !== 'string') bad();
      }
      const field = k === 'node' ? 'children' : 'elements';
      keys.push(field);
      if (!Array.isArray(x[field])) bad();
      for (const item of x[field]) pending.push(item);
    } else {
      keys.push('value');
      scalar(k, x.value, revised);
      if (k === 'reference') {
        if (x.kind !== (x.value.startsWith('~>') ? 'pointer' : 'clone')) bad();
        keys.push('kind');
        referencesPresent = true;
      }
    }
    if (!shape(x, keys)) bad();
  }
  return { duplicate, referencesPresent };
}
