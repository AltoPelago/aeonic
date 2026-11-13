import { parentPort, workerData } from 'node:worker_threads';
import { evaluateComparisonText } from '../src/index.js';
import { evaluateArithmeticText } from '../src/arithmetic.js';
import { evaluateRationalArithmeticText } from '../src/rational-arithmetic.js';

const engines = { comparison: evaluateComparisonText, finite: evaluateArithmeticText, rational: evaluateRationalArithmeticText };
const resultText = JSON.stringify(engines[workerData.lane](workerData.requestText));
if (Buffer.byteLength(resultText) > 1048576) throw new Error('Playground result exceeds 1 MiB.');
parentPort.postMessage(resultText);
