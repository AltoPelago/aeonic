import { exceedsJsonDepth, parseStrictJson } from '../src/json.js';
import { parseRationalArithmeticEnvelope } from '../src/rational-json.js';

export function parseOutputPolicyText(text) {
  if (typeof text !== 'string' || /[\uD800-\uDFFF]/u.test(text)) throw new TypeError('Output policy must be Unicode scalar JSON text.');
  if (Buffer.byteLength(text) > 16384 || exceedsJsonDepth(text, 8)) throw new RangeError('Playground output policy exceeds its text/depth allowance.');
  // Validate it as one standalone JSON value before wrapping it for the existing
  // token-preserving decoder. Numerical payload mistakes must reach policy
  // validation, rather than overflow/round/lose bytes in a host Number conversion.
  parseStrictJson(text);
  return parseRationalArithmeticEnvelope('{"fixture":{"request":' + text + '}}').fixture.request;
}
