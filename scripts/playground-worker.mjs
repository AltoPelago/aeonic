import { evaluateListText } from '../src/list.js';
import { evaluateStringText } from '../src/string.js';
import { runWtcPlaygroundProgram } from './wtc-playground-program.mjs';
import { evaluateKnownOffsetMaterializationText } from '../src/temporal-known-offset-materialization.js';
import { evaluateKnownOffsetArithmeticText } from '../src/temporal-known-offset-arithmetic.js';
import { evaluateKnownOffsetText } from '../src/temporal-known-offset.js';
import { evaluateCivilAnchorText } from '../src/temporal-civil-anchor.js';
import { evaluateCivilClockText } from '../src/temporal-civil-clock.js';
import { evaluateCivilDateTimeText } from '../src/temporal-civil-datetime.js';
import { evaluateTemporalText } from '../src/temporal-civil-date.js';
import { parentPort, workerData } from 'node:worker_threads';
import { evaluateComparisonText } from '../src/index.js';
import { evaluateArithmeticText } from '../src/arithmetic.js';
import { evaluateRationalArithmeticText } from '../src/rational-arithmetic.js';
import { evaluateArithmeticAndMaterializeText, evaluateRationalArithmeticAndMaterializeText } from '../src/convenience.js';
import { parseOutputPolicyText } from './playground-output-policy.mjs';

const engines = { list: evaluateListText, string: evaluateStringText, wtc: runWtcPlaygroundProgram, offsetMaterialization: evaluateKnownOffsetMaterializationText, offsetArithmetic: evaluateKnownOffsetArithmeticText, offset: evaluateKnownOffsetText, anchor: evaluateCivilAnchorText, clock: evaluateCivilClockText, datetime: evaluateCivilDateTimeText, temporal: evaluateTemporalText, comparison: evaluateComparisonText, finite: evaluateArithmeticText, rational: evaluateRationalArithmeticText };
let result;
if (workerData.outputPolicyText !== undefined) {
  if (!['finite', 'rational'].includes(workerData.lane)) throw new TypeError('Combined arithmetic is unavailable for comparison.');
  const output = parseOutputPolicyText(workerData.outputPolicyText);
  result = (workerData.lane === 'finite' ? evaluateArithmeticAndMaterializeText : evaluateRationalArithmeticAndMaterializeText)(workerData.requestText, output);
} else result = engines[workerData.lane](workerData.requestText);
const resultText = JSON.stringify(result);
if (Buffer.byteLength(resultText) > 1048576) throw new Error('Playground result exceeds 1 MiB.');
parentPort.postMessage(resultText);
