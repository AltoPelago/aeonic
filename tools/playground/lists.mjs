import { stableJson } from './model.mjs';

const maxRequest = 262144;
const encoder = new TextEncoder();
const $ = (id) => document.getElementById(id);
import { parseStrictJson, exceedsJsonDepth } from '../../src/json.js';
const str = (value) => ({ category: 'string', value });
const num = (value) => ({ category: 'finiteNumber', value });
const list = (elements) => ({ category: 'list', elements });
const demo = [
  str('apple'),
  num('1.0'),
  list([str('pear'), str('plum')]),
  { category: 'boolean', value: true },
];
const examples = {
  reverse: [
    'Reverse the order',
    'Only the outer order changes. Inspect the nested list before and after.',
    [demo],
  ],
  at: [
    'Select one element',
    'Enter a position or select an index beside an element. Try −1 for the last.',
    [
      [
        str('north'),
        { ...num('1.0'), metadata: { attributes: [{ key: 'unit', value: str('kg') }] } },
        str('south'),
      ],
    ],
    ['1'],
  ],
  slice: [
    'Extract a range',
    'Include Start and exclude End. Leave End empty to take the remainder.',
    [demo],
    ['1', '-1'],
  ],
  concat: [
    'Join two or more lists',
    'Lists join in order. Empty lists are allowed.',
    [
      [str('alpha'), num('2')],
      [str('beta'), { category: 'reference', kind: 'pointer', value: '~>items[0]' }],
    ],
  ],
  length: ['Count elements', 'Each nested list counts as one element.', [demo]],
};
const buttons = new Map();
function node(type, text = '', cls = '') {
  const el = document.createElement(type);
  el.textContent = text;
  el.className = cls;
  return el;
}
let op = 'reverse',
  raw = false,
  revision = 0,
  requestId = 0,
  lastComposer;
function edit() {
  revision++;
  $('results').replaceChildren();
  $('sent').hidden = true;
  $('status').textContent = 'Run the current request to see the result.';
  $('title').textContent = raw ? 'Request' : op;
  $('help').textContent = raw
    ? 'Edit the complete request. The composer retains its separate inputs.'
    : examples[op][1];
}
function button(label, click) {
  const b = node('button', label, 'text-button');
  b.onclick = click;
  return b;
}
function refresh() {
  const groups = [...$('fields').children];
  groups.forEach((group, i) => {
    group.querySelector('legend').textContent = op === 'concat' ? 'List ' + (i + 1) : 'List';
    group.querySelector('.remove-list').hidden = groups.length <= 2;
    [...group.querySelector('.list-items').children].forEach((row, j) => {
      const pos = row.firstChild;
      pos.textContent = String(j);
      pos.setAttribute('aria-label', 'Select index ' + j);
      row.children[1].setAttribute('aria-label', 'Element ' + j + ' type');
      row.children[2].setAttribute('aria-label', 'Element ' + j + ' value');
      row.lastChild.setAttribute('aria-label', 'Remove element ' + j);
    });
  });
  $('add').disabled = groups.length >= 256;
  edit();
}
function addRow(parent, value) {
  const row = node('div', '', 'list-row');
  const pos =
    op === 'at'
      ? button('', () => {
          $('index').value = pos.textContent;
          edit();
        })
      : node('small');
  const type = node('select');
  for (const [key, title] of [
    ['string', 'String'],
    ['finiteNumber', 'Number'],
    ['boolean', 'Boolean'],
    ['descriptor', 'Value JSON'],
  ])
    type.add(new Option(title, key));
  type.value =
    Object.keys(value).length === 2 && ['string', 'finiteNumber', 'boolean'].includes(value.category)
      ? value.category
      : 'descriptor';
  const input = node('textarea');
  input.maxLength = maxRequest;
  input.spellcheck = false;
  input.value = type.value === 'descriptor' ? JSON.stringify(value) : String(value.value);
  input.oninput = edit;
  function hint() {
    input.rows = type.value === 'descriptor' ? 3 : 1;
    input.placeholder =
      type.value === 'boolean'
        ? 'true or false'
        : type.value === 'descriptor'
          ? 'Complete value descriptor'
          : 'Value';
  }
  hint();
  type.onchange = () => {
    hint();
    edit();
  };
  row.append(
    pos,
    type,
    input,
    button('×', () => {
      row.remove();
      refresh();
    }),
  );
  parent.append(row);
}
function addList(items) {
  const group = node('fieldset'),
    rows = node('div', '', 'list-items');
  const remove = button('Remove list', () => {
    group.remove();
    refresh();
  });
  remove.classList.add('remove-list');
  group.append(
    node('legend'),
    rows,
    button('+ Element', () => {
      addRow(rows, str(''));
      refresh();
      rows.lastChild.querySelector('textarea').focus();
    }),
    remove,
  );
  for (const item of items) addRow(rows, item);
  $('fields').append(group);
}
function select(name) {
  op = name;
  raw = false;
  lastComposer = undefined;
  for (const [key, b] of buttons) b.setAttribute('aria-pressed', String(key === name));
  $('fields').replaceChildren();
  $('indices').replaceChildren();
  $('add').hidden = name !== 'concat';
  for (const items of examples[op][2]) addList(items);
  (examples[op][3] ?? []).forEach((v, i) => {
    const label = node('label', name === 'at' ? 'Index' : i ? 'End (optional)' : 'Start');
    const field = node('input');
    field.id = i ? 'end' : 'index';
    field.value = v;
    field.oninput = edit;
    field.maxLength = 4096;
    label.append(field);
    $('indices').append(label);
  });
  refresh();
  mode(false);
}
function compose() {
  let remaining = maxRequest;
  function read(field) {
    const v = field.value;
    remaining -= v.length;
    if (remaining < 0) throw Error('Playground request exceeds 256 KiB.');
    return v;
  }
  const operands = [...$('fields').querySelectorAll('.list-items')].map((rows) =>
    list(
      [...rows.children].map((row) => {
        const category = row.children[1].value,
          value = read(row.children[2]);
        if (category === 'descriptor') {
          if (exceedsJsonDepth(value, 32)) throw Error('Use Request JSON for deeper descriptors.');
          const descriptor = parseStrictJson(value);
          // Never convert JSON numbers to potentially rounded host data.
          JSON.stringify(descriptor, (_, v) => {
            if (typeof v === 'number') throw Error('Use text for numerical payloads.');
            return v;
          });
          return descriptor;
        }
        if (category === 'boolean') {
          if (!['true', 'false'].includes(value)) throw Error('Enter true or false for a Boolean.');
          return { category, value: value === 'true' };
        }
        return { category, value };
      }),
    ),
  );
  if ($('index')) operands.push(num(read($('index'))));
  if ($('end')?.value) operands.push(num(read($('end'))));
  return JSON.stringify({ binding: 'aeonic.operations.list.v1', operation: op, input: { operands } });
}
function checkedText() {
  const text = raw ? $('json').value : compose();
  if (encoder.encode(text).length > maxRequest) throw Error('Playground request exceeds 256 KiB.');
  return text;
}
function mode(next) {
  if (next && !raw) {
    try {
      const draft = checkedText();
      if (lastComposer !== draft) $('json').value = draft;
      lastComposer = draft;
    } catch (e) {
      $('status').textContent = e.message;
      return;
    }
  }
  raw = next;
  $('raw').setAttribute('aria-pressed', String(raw));
  $('compose').setAttribute('aria-pressed', String(!raw));
  $('editor').hidden = raw;
  $('raw-panel').hidden = !raw;
  edit();
}
function render(run) {
  const card = node('article', '', 'run-result'),
    r = run.result;
  card.append(node('h3', run.runtime));
  card.dataset.outcome = r?.outcome ?? 'error';
  if (!r) card.append(node('p', run.error));
  else {
    if (r.outcome === 'value') {
      const v = r.value;
      card.append(
        node('strong', v.category === 'list' ? v.elements.length + ' elements' : v.category, 'list-summary'),
      );
      const items = v.category === 'list' ? v.elements : [v];
      const preview = node('div', '', 'list-result');
      for (const [i, item] of items.slice(0, 32).entries()) {
        const row = node('div', '', 'list-preview');
        const summary = item.elements
          ? item.elements.length + ' elements'
          : item.category === 'node'
            ? '<' + item.tag + '>'
            : item.entries
              ? item.entries.length + ' entries'
              : item.category === 'string' || item.category === 'trimtick'
                ? JSON.stringify(item.value)
                : String(item.value);
        row.append(
          node('small', v.category === 'list' ? String(i) : '·'),
          node('code', summary),
          node('small', item.category),
        );
        preview.append(row);
      }
      if (items.length > 32)
        preview.append(node('small', 'Showing 32 elements. Expand the complete response for all values.'));
      card.append(preview);
      if (v.metadata) card.append(node('pre', JSON.stringify(v.metadata, null, 2)));
      if (r.metadata.referencesPresent)
        card.append(node('p', 'References preserved. Validate destination targets before saving.', 'notice'));
      if (v.category === 'list')
        card.append(
          button('Reverse this result', () => {
            select('reverse');
            mode(true);
            $('json').value = JSON.stringify({
              binding: 'aeonic.operations.list.v1',
              operation: 'reverse',
              input: { operands: [v] },
            });
            edit();
          }),
        );
    } else card.append(node('p', r.reason + ' · ' + r.stage, 'result-value'));
    card.append(node('p', 'Work · ' + r.work));
    const details = node('details');
    details.append(node('summary', 'Complete API response'), node('pre', JSON.stringify(r, null, 2)));
    card.append(details);
  }
  $('results').append(card);
}
async function run() {
  if ($('run').disabled) return;
  const current = revision,
    id = ++requestId;
  $('run').disabled = true;
  $('sent').hidden = true;
  $('results').replaceChildren();
  $('status').textContent = 'Running…';
  try {
    const requestText = checkedText();
    const response = await fetch('/api/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lane: 'list', runtime: $('runtime').value, requestText }),
    });
    const body = await response.json();
    if (current !== revision || id !== requestId) return;
    if (!response.ok) throw Error(body.error);
    const { runs } = body;
    $('status').textContent = runs.some((x) => x.status !== 'completed')
      ? 'Runtime error'
      : runs.length === 1
        ? 'Completed'
        : stableJson(runs[0].result) === stableJson(runs[1].result)
          ? 'Both providers agree'
          : 'Providers differ';
    runs.forEach(render);
    $('sent-text').textContent = requestText;
    $('sent').hidden = false;
  } catch (e) {
    if (current === revision && id === requestId) $('status').textContent = e.message;
  } finally {
    if (id === requestId) $('run').disabled = false;
  }
}
for (const [name, [description]] of Object.entries(examples)) {
  const b = node('button', name, 'example-button');
  b.append(node('span', description));
  b.onclick = () => select(name);
  buttons.set(name, b);
  $('example-list').append(b);
}
$('add').onclick = () => {
  addList([]);
  refresh();
};
$('compose').onclick = () => mode(false);
$('raw').onclick = () => mode(true);
$('reset').onclick = () => select(op);
$('runtime').onchange = edit;
$('json').oninput = edit;
$('json').maxLength = maxRequest;
$('run').onclick = run;
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault();
    run();
  }
});
select(op);
try {
  const { python } = await (await fetch('/api/info')).json();
  if (python.available) for (const option of $('runtime').options) option.disabled = false;
  $('runtime-info').textContent = python.available ? 'Both providers available' : python.message;
} catch {
  $('runtime-info').textContent = 'Could not check Python availability.';
}
