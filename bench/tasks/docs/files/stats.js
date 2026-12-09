/** Sum of an array of numbers. */
function sum(xs) { return xs.reduce((a, b) => a + b, 0); }
/** Arithmetic mean; NaN for an empty array. */
function mean(xs) { return xs.length ? sum(xs) / xs.length : NaN; }
/** Median; averages the two middle values for even lengths. */
function median(xs) {
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
module.exports = { sum, mean, median };
