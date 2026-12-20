let counter;
export function initialize(shared) {
  counter = shared;
}
export async function resolve(specifier, context, next) {
  const result = await next(specifier, context);
  if (/\/(?:wtc-authority|temporal-wtc)\.js$/.test(result.url)) {
    Atomics.add(counter, 0, 1);
    throw new Error('Civil-day shift imported a timezone provider');
  }
  return result;
}
