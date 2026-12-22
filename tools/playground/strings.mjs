import { stableJson } from './model.mjs';

const maxRequest = 262144;
const encoder = new TextEncoder();
const $ = (id) => document.getElementById(id);
const examples = {
  charAt: ['Select one scalar', 'Choose a position below or enter an exact integer.', ['A😀e\u0301B', '1']],
  length: [
    'Count scalar values',
    'Try deleting the flag or the accent to see how the count changes.',
    ['🇦🇺 · cafe\u0301'],
  ],
  slice: [
    'Extract a range',
    'Start is inclusive. End is exclusive. Leave End blank for the remainder.',
    ['Hello, 🌍!', '7', '-1'],
  ],
  concat: [
    'Join two or more strings',
    'Strings join in order. Include any spaces or separators you want.',
    ['Hello', ', ', '世界'],
  ],
  contains: [
    'Find a literal substring',
    'Matching is case-sensitive. An empty needle always matches.',
    ['One\ntwo', 'e\nt'],
  ],
  trim: [
    'Remove boundary whitespace',
    'Select which edges to trim. Internal whitespace stays intact.',
    ['\u00a0  Hello  world\t', 'both'],
  ],
};
const buttons = new Map();
const node = (kind, text, cls = '') => {
  const el = document.createElement(kind);
  el.textContent = text;
  el.className = cls;
  return el;
};
let op = 'charAt',
  raw = false,
  controls = [],
  revision = 0,
  requestId = 0;
function inputType(i) {
  if (i === 0) return 'string';
  if (op === 'trim') return 'mode';
  return op === 'slice' || op === 'charAt' ? 'finiteNumber' : 'string';
}
function request() {
  let remaining = maxRequest;
  for (const field of controls) {
    remaining -= field.value.length;
    if (remaining < 0) throw new RangeError('Playground logical request exceeds 256 KiB.');
  }
  const operands = [],
    policy = {};
  controls.forEach((field, i) => {
    const category = inputType(i),
      value = field.value;
    if (category === 'mode') policy.mode = value;
    else if (!(op === 'slice' && i === 2 && value === '')) operands.push({ category, value });
  });
  return { binding: 'aeonic.operations.string.v1', operation: op, input: { operands }, policy };
}
function edit() {
  revision++;
  $('results').replaceChildren();
  $('sent').hidden = true;
  $('status').textContent = 'Run the current request to see the result.';
  $('title').textContent = raw ? 'Request' : op;
  $('help').textContent = raw
    ? 'Edit the complete request, including derived number bundles. Composer keeps its own inputs.'
    : examples[op][1];
  if (raw) return;
  const scalars = [];
  let count = 0;
  if (controls[0].value.length > maxRequest) {
    $('scalars').replaceChildren();
    $('tip').textContent = '';
    $('count').textContent = 'Input exceeds the playground limit.';
    return;
  }
  for (const ch of controls[0].value) {
    if (count < 32) scalars.push(ch);
    count++;
  }
  $('count').textContent = 'First string · ' + count + ' scalar' + (count === 1 ? '' : 's');
  const pick = op === 'charAt';
  $('tip').textContent =
    (pick ? 'Select a scalar to set its index. ' : '') + (count > 32 ? 'Showing the first 32.' : '');
  $('scalars').replaceChildren();
  scalars.forEach((ch, i) => {
    const tile = node(pick ? 'button' : 'div', '');
    const cp = 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
    tile.append(
      node('small', String(i)),
      node('strong', { ' ': '␣', '\t': '⇥', '\n': '↵' }[ch] ?? ch),
      node('small', cp),
    );
    if (pick) {
      tile.setAttribute('aria-label', 'Index ' + i + ', ' + cp);
      tile.setAttribute('aria-pressed', String(controls[1].value === String(i)));
      tile.onclick = () => {
        controls[1].value = String(i);
        edit();
        $('scalars').children[i].focus();
      };
    }
    $('scalars').append(tile);
  });
}
function draw(values) {
  const parent = $('fields');
  parent.replaceChildren();
  controls = values.map((value, i) => {
    const type = inputType(i);
    const field = node(type === 'mode' ? 'select' : type === 'string' ? 'textarea' : 'input', '');
    const label = node(
      'label',
      op === 'concat'
        ? 'String ' + (i + 1)
        : i === 0
          ? 'String'
          : op === 'contains'
            ? 'Needle'
            : op === 'trim'
              ? 'Edges'
              : op === 'charAt'
                ? 'Index'
                : i === 1
                  ? 'Start'
                  : 'End (optional)',
    );
    if (type === 'mode') for (const m of ['both', 'start', 'end']) field.append(new Option(m, m));
    if (type === 'string') field.rows = 2;
    if (type !== 'mode') field.maxLength = maxRequest;
    field.spellcheck = false;
    field.id = 'operand-' + i;
    field.value = value;
    field.oninput = edit;
    label.append(field);
    parent.append(label);
    if (op === 'concat' && values.length > 2) {
      const remove = node('button', 'Remove string ' + (i + 1), 'remove');
      remove.onclick = () => {
        draw(controls.filter((_, j) => j !== i).map((c) => c.value));
        $('add').focus();
      };
      parent.append(remove);
    }
    return field;
  });
  $('add').hidden = op !== 'concat';
  $('add').disabled = values.length >= 256;
  edit();
}
let lastComposer;
function checkedText() {
  const text = raw ? $('json').value : JSON.stringify(request());
  if (text.length > maxRequest || encoder.encode(text).length > maxRequest)
    throw new RangeError('Playground logical request exceeds 256 KiB.');
  return text;
}
function mode(useRaw) {
  if (useRaw && !raw) {
    let draft;
    try {
      draft = checkedText();
    } catch (error) {
      $('status').textContent = error.message;
      return;
    }
    if (draft !== lastComposer) $('json').value = draft;
    lastComposer = draft;
  }
  raw = useRaw;
  $('raw').setAttribute('aria-pressed', String(raw));
  $('compose').setAttribute('aria-pressed', String(!raw));
  $('editor').hidden = raw;
  $('raw-panel').hidden = !raw;
  edit();
}
function select(name) {
  lastComposer = undefined;
  op = name;
  for (const [key, b] of buttons) b.setAttribute('aria-pressed', String(key === op));
  draw(examples[name][2]);
  mode(false);
}
function render(run) {
  const card = node('article', '', 'run-result');
  card.append(node('h3', run.runtime));
  const r = run.result;
  card.dataset.outcome = r?.outcome ?? 'error';
  if (!r) card.append(node('p', run.error, 'result-value'));
  else {
    const v = r.value;
    card.append(
      node(
        'p',
        v ? (v.category === 'string' ? JSON.stringify(v.value) : String(v.value)) : r.reason,
        'result-value string-result',
      ),
    );
    card.append(node('p', (v ? v.category : 'Diagnostic · ' + r.stage) + ' · Work ' + r.work, 'result-kind'));
    const details = node('details', '');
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
      body: JSON.stringify({ lane: 'string', runtime: $('runtime').value, requestText }),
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
  draw([...controls.map((c) => c.value), '']);
  controls.at(-1).focus();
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
