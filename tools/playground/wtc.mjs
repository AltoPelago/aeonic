const $ = (id) => document.getElementById(id),
  B = 'aeonic.operations.temporal.wtc.v1',
  P = 'aeon.wtc.zone-resolution.v1';
const examples = {
  elapsedDST: '2024-03-31T01:30:00&Test/Shift',
  elapsedDifference: '2024-03-31T12:00:00&Test/Shift',
  elapsedLeap: '2024-06-30T23:59:59.25Z&Etc/UTC',
  elapsedDeleted: '2024-11-30T23:59:58Z&Etc/UTC',
  shiftGap: '2024-03-30T02:30:00.2500+01:00&Test/Shift',
  shiftOverlap: '2024-10-26T02:30:00+02:00&Test/Shift',
  shiftLeap: '2024-02-28T09:00:00-00:00&Test/Constant',
  normal: '2024-01-01T10:00:00&Test/Constant',
  gap: '2024-03-31T02:30:00&Test/Shift',
  overlap: '2024-10-27T02:30:00-00:00&Test/Shift',
  conflict: '2024-01-01T10:00:00+00:00&Test/Constant',
  projection: '2024-01-01T10:00:00Z&Test/Constant',
  seconds: '2024-01-01T00:00:36&Test/Seconds',
};
let program = [],
  latest = [],
  busy = false,
  sequence = 0;
const canonical = (x) =>
  JSON.stringify(x, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
function prior() {
  const index = Number($('source').value);
  return latest[index]?.result;
}
function elapsedSource() {
  const index = $('elapsed-from').value;
  const value = index === '' ? null : latest[Number(index)]?.result.value;
  return value?.instant ?? value;
}
function elapsedRequest(operation) {
  const shift = operation === 'shiftElapsed',
    claim = (text) => ({ datatype: 'wtc', text });
  const first = elapsedSource() ?? claim($('claim').value);
  const input = shift
    ? { source: first, duration: { number: { category: 'finiteNumber', value: $('duration').value } } }
    : { left: first, right: claim($('right').value) };
  const policy = { profile: 'aeon.wtc.elapsed.v1' };
  for (const [key, value] of Object.entries(input)) {
    if (value.datatype === 'wtc' && !value.text.includes('Z&'))
      policy[key] = { disambiguation: $('elapsed-choice').value };
  }
  return { binding: 'aeonic.operations.temporal.wtc-elapsed.v1', operation, input, policy };
}
function makeRequest() {
  const operation = $('operation').value,
    request = { binding: B, profile: P, operation, input: {} };
  if (operation === 'materializeElapsed')
    return {
      binding: 'aeonic.operations.temporal.wtc-elapsed-materialization.v1',
      operation,
      input: { instant: elapsedSource() },
      policy: {
        profile: 'aeon.wtc.elapsed-materialization.v1',
        form: $('elapsed-form').value,
        fractionScale: $('scale').value,
      },
    };
  if (operation.endsWith('Elapsed')) return elapsedRequest(operation);
  if (operation === 'shiftCivilDay')
    return {
      binding: 'aeonic.operations.temporal.wtc-civil-day.v1',
      operation,
      input: { claim: { datatype: 'wtc', text: $('claim').value } },
      policy: { profile: 'aeon.wtc.civil-day.v1', count: $('count').value },
    };
  if (operation === 'resolve') {
    request.input.claim = { datatype: 'wtc', text: $('claim').value };
    request.policies = { conflictAuthority: $('conflict').value, disambiguation: $('overlap').value };
  } else {
    const source = prior();
    if (source?.assessment) {
      if (operation === 'export' && source.outcome === 'value' && source.outputPolicy.action)
        request.input.materialization = {
          record: 'materialization.v1',
          ...Object.fromEntries(
            ['assessment', 'target', 'outputPolicy', 'transformations', 'losses'].map((k) => [k, source[k]]),
          ),
        };
      else request.input.assessment = source.assessment;
    }
    if (operation === 'materializeGap') {
      const action = $('gap-action').value;
      request.outputPolicy = {
        action,
        ...(action === 'null'
          ? { nullType: $('null-type').value, reason: $('null-reason').value }
          : ['previousValid', 'nextValid'].includes(action)
            ? { fractionScale: $('scale').value === 'minimal' ? '0' : $('scale').value }
            : {}),
      };
    } else {
      const mode = $('export-mode').value;
      request.outputPolicy = {
        mode,
        ...(mode === 'preserve-null'
          ? {}
          : mode === 'resolved-wtc'
            ? { spelling: 'canonical', fractionScale: $('scale').value }
            : { spelling: 'preserve', fractionScale: 'authored' }),
      };
      request.permittedLosses = Array.from(
        document.querySelectorAll('input[name="loss"]:checked'),
        (x) => x.value,
      );
    }
  }
  return request;
}
function describe() {
  const op = $('operation').value;
  const first = elapsedSource() ? 'step ' + (Number($('elapsed-from').value) + 1) : $('claim').value;
  if (op === 'materializeElapsed') {
    if (!elapsedSource())
      return 'Run a shift by SI seconds first, then choose its result as the first operand.';
    return (
      'Format ' +
      first +
      ' as ' +
      ($('elapsed-form').value === 'local-wtc' ? 'local WTC with its exact offset' : 'UTC-anchored WTC') +
      ' using ' +
      $('scale').value +
      ' fractional digits. Keep the instant for chaining.'
    );
  }
  if (op === 'shiftElapsed')
    return 'Shift ' + first + ' by ' + $('duration').value + ' SI seconds. Keep the source zone.';
  if (op === 'differenceElapsed')
    return 'Subtract ' + $('right').value + ' from ' + first + ' on the continuous TAI timeline.';
  if (op === 'shiftCivilDay')
    return (
      'Shift ' +
      $('claim').value +
      ' by ' +
      $('count').value +
      ' calendar days. The wall clock and zone spelling stay intact. No lookup or assessment.'
    );
  return op === 'resolve'
    ? `Assess ${$('claim').value} with conflict authority ${$('conflict').value} and overlap choice ${$('overlap').value}.`
    : op === 'materializeGap'
      ? `Use prior result ${Number($('source').value) + 1} and explicitly request ${$('gap-action').value}. The original assessment stays intact.`
      : `Export prior result ${Number($('source').value) + 1} using ${$('export-mode').value}; only this call’s checked losses are permitted.`;
}
function update() {
  const op = $('operation').value,
    action = $('gap-action').value;
  const shift = op === 'shiftCivilDay';
  const elapsed = op.endsWith('Elapsed');
  const materialize = op === 'materializeElapsed';
  $('elapsed-fields').hidden = !elapsed;
  $('elapsed-form-field').hidden = !materialize;
  $('elapsed-choice-field').hidden = materialize;
  const menu = $('elapsed-from');
  menu.options[0].textContent = materialize ? 'Choose an elapsed instant' : 'Enter a claim';
  if (materialize && !menu.value && menu.options.length > 1) menu.selectedIndex = menu.options.length - 1;
  $('run').disabled = busy || (materialize && !elapsedSource());
  $('duration-field').hidden = op !== 'shiftElapsed';
  $('right-field').hidden = op !== 'differenceElapsed';
  $('claim-fields').hidden = elapsed ? materialize || !!elapsedSource() : !shift && op !== 'resolve';
  $('count-field').hidden = !shift;
  $('resolve-fields').hidden = op !== 'resolve';
  $('source-field').hidden = elapsed || shift || op === 'resolve';
  $('gap-fields').hidden = op !== 'materializeGap';
  $('export-fields').hidden = op !== 'export';
  $('null-fields').hidden = action !== 'null';
  $('scale-field').hidden = !(
    materialize ||
    (op === 'materializeGap' && ['previousValid', 'nextValid'].includes(action)) ||
    (op === 'export' && $('export-mode').value === 'resolved-wtc')
  );
  $('description').textContent = describe();
  $('request').value = JSON.stringify(makeRequest(), null, 2);
  if (latest.length) $('status').textContent = 'Inputs changed · previous run shown.';
}
function sources(preferLatest = false) {
  const menu = $('elapsed-from'),
    previous = menu.value;
  menu.replaceChildren(new Option('Enter a claim', ''));
  latest.forEach(({ result }, i) => {
    const instant = result.value?.instant ?? result.value;
    if (instant?.record === 'elapsedInstant.v1')
      menu.append(new Option('Step ' + (i + 1) + ' · ' + instant.current.local, String(i)));
  });
  menu.value = previous;
  if (menu.selectedIndex < 0) menu.value = '';
  const old = $('source').value;
  $('source').replaceChildren();
  for (let i = 0; i < latest.length; i++)
    if (latest[i].result.assessment) {
      const option = document.createElement('option');
      option.value = String(i);
      option.textContent = `${i + 1} · ${latest[i].result.outcome}`;
      $('source').append(option);
    }
  if (!preferLatest && Array.from($('source').options).some((o) => o.value === old)) $('source').value = old;
  else $('source').value = $('source').options[$('source').options.length - 1]?.value ?? '';
}
function clear() {
  sequence++;
  program = [];
  latest = [];
  $('operation').value = $('example').value.startsWith('shift') ? 'shiftCivilDay' : 'resolve';
  const sample = $('example').value;
  if (sample.startsWith('elapsed'))
    $('operation').value = sample === 'elapsedDifference' ? 'differenceElapsed' : 'shiftElapsed';
  $('duration').value = ['elapsedLeap', 'elapsedDeleted'].includes(sample) ? '1' : '3600';
  $('right').value = '2024-03-30T12:00:00&Test/Shift';
  $('elapsed-choice').value = 'preserve';
  $('elapsed-form').value = 'local-wtc';
  $('scale').value = 'minimal';
  $('count').value = '1';
  $('claim').value = examples[$('example').value];
  $('results').replaceChildren();
  $('authority').textContent = '';
  $('history').textContent = '[]';
  $('status').textContent = 'New chain · no state carried over.';
  sources();
  update();
}
function render(runs) {
  $('results').replaceChildren();
  for (const run of runs) {
    const title = document.createElement('h3');
    title.textContent = run.runtime.toUpperCase();
    $('results').append(title);
    if (run.status !== 'completed') {
      const p = document.createElement('p');
      p.textContent = run.error;
      $('results').append(p);
      continue;
    }
    const last = run.result.steps.at(-1),
      value = last.result;
    const h = document.createElement('p');
    h.className = 'result-value';
    const literal = value.value?.literal,
      current = value.value?.current ?? value.value?.instant?.current,
      number = value.value?.number;
    h.textContent = literal
      ? literal.text
      : current
        ? current.local +
          (current.fraction === '0' ? '' : '.' + current.fraction) +
          (current.leap === 'inserted' ? ' · inserted second after this clock second' : '') +
          ' · ' +
          current.zone
        : number
          ? number.coefficient + (number.exponent === '0' ? '' : 'e' + number.exponent) + ' SI seconds'
          : value.outcome === 'derived'
            ? value.derivedClaim.text
            : ['failure', 'diagnostic'].includes(value.outcome)
              ? value.reason
              : value.outcome === 'assessment'
                ? `${value.assessment.disposition} · ${value.assessment.zoneMapping?.cardinality ?? 'UTC projection'}`
                : value.target.kind === 'typedNull'
                  ? `null<${value.target.of}> · ${value.target.reason}`
                  : value.target.text;
    const pre = document.createElement('pre');
    pre.textContent = JSON.stringify(last, null, 2);
    $('results').append(h);
    if (current) {
      const detail = document.createElement('p');
      detail.textContent =
        'UTC offset ' +
        current.offsetSeconds +
        ' s · TAI ' +
        current.tai.coefficient +
        'e' +
        current.tai.exponent +
        ' s since 1970 TAI';
      $('results').append(detail);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = literal ? 'Shift this instant' : 'Materialize this instant';
      button.addEventListener('click', () => {
        $('operation').value = literal ? 'shiftElapsed' : 'materializeElapsed';
        $('elapsed-from').value = String(run.result.steps.length - 1);
        update();
        $(literal ? 'duration' : 'elapsed-form').focus();
      });
      $('results').append(button);
    }
    if (value.outcome === 'derived') {
      const disposition = document.createElement('p');
      disposition.textContent = 'Offset · ' + value.offsetDisposition + ' · Unassessed';
      $('results').append(disposition);
      for (const [op, label] of [
        ['shiftCivilDay', 'Shift again'],
        ['resolve', 'Assess derived claim'],
      ]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.addEventListener('click', () => {
          $('claim').value = value.derivedClaim.text;
          $('operation').value = op;
          update();
          $('claim').focus();
        });
        $('results').append(button);
      }
    }
    $('results').append(pre);
    $('authority').textContent = JSON.stringify(run.result.authority, null, 2);
  }
}
$('operation-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  if (program.length >= 8) {
    $('status').textContent = 'Eight-step limit reached. Start a new chain.';
    return;
  }
  const requestText = $('request').value,
    shift = $('operation').value === 'shiftCivilDay',
    elapsed = $('operation').value.endsWith('Elapsed'),
    source = elapsed
      ? elapsedSource()
        ? Number($('elapsed-from').value)
        : null
      : shift || $('operation').value === 'resolve' || !$('source').value
        ? null
        : Number($('source').value),
    next = [
      ...program,
      {
        requestText,
        source,
        ...($('operation').value === 'materializeElapsed'
          ? { materializeElapsed: true }
          : elapsed
            ? { elapsed: true }
            : {}),
        ...(shift ? { civilDay: true } : {}),
      },
    ];
  if (new TextEncoder().encode(JSON.stringify({ steps: next })).length > 262144) {
    $('status').textContent = 'Program exceeds 256 KiB. Start a new chain.';
    return;
  }
  busy = true;
  $('run').disabled = true;
  const ticket = ++sequence;
  try {
    const response = await fetch('/api/evaluate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          lane: 'wtc',
          runtime: $('runtime').value,
          requestText: JSON.stringify({ steps: next }),
        }),
      }),
      body = await response.json();
    if (ticket !== sequence) return;
    if (!response.ok) throw new Error(body.error ?? 'Playground request failed');
    render(body.runs);
    const completed = body.runs.filter((r) => r.status === 'completed');
    if (completed.length === body.runs.length) {
      program = next;
      latest = completed[0].result.steps;
      sources(true);
      for (const box of document.querySelectorAll('input[name="loss"]')) box.checked = false;
      update();
      $('history').textContent = JSON.stringify(
        latest.map((x, i) => ({ step: i + 1, work: x.result.work, trace: x.trace })),
        null,
        2,
      );
      $('status').textContent =
        completed.length === 2
          ? canonical(completed[0].result) === canonical(completed[1].result)
            ? 'Completed · providers agree.'
            : 'Completed · providers differ; inspect both results.'
          : 'Completed · actual API results.';
    } else $('status').textContent = 'Run failed · chain unchanged.';
  } catch (error) {
    if (ticket === sequence) $('status').textContent = error.message;
  } finally {
    busy = false;
    $('run').disabled = $('operation').value === 'materializeElapsed' && !elapsedSource();
  }
});
for (const id of [
  'operation',
  'claim',
  'count',
  'duration',
  'right',
  'elapsed-form',
  'elapsed-choice',
  'elapsed-from',
  'conflict',
  'overlap',
  'source',
  'gap-action',
  'null-type',
  'null-reason',
  'export-mode',
  'scale',
])
  $(id).addEventListener('input', update);
for (const checkbox of document.querySelectorAll('input[name="loss"]'))
  checkbox.addEventListener('change', update);
$('build').addEventListener('click', update);
$('reset').addEventListener('click', clear);
$('example').addEventListener('change', clear);
$('request').addEventListener('input', () => {
  $('status').textContent = 'Request JSON edited · previous run shown.';
  $('description').textContent =
    'Run this exact logical JSON with the selected prior state; the API validates its operation and policies.';
});
$('runtime').addEventListener('change', () => {
  sequence++;
  if (program.length) {
    program = [];
    latest = [];
    sources();
    $('status').textContent = 'Runtime changed · new chain required.';
    update();
  }
});
fetch('/api/info')
  .then((r) => r.json())
  .then((info) => {
    if (info.python.available) for (const option of $('runtime').options) option.disabled = false;
    $('runtime-info').textContent = info.python.available
      ? `${info.javascript} · ${info.python.version}`
      : info.python.message;
  })
  .catch(() => {
    $('runtime-info').textContent = 'Could not inspect Python; JavaScript remains available.';
  });
clear();
