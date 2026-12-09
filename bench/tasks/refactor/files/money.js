function formatUSD(amount) {
  const n = Math.round(amount * 100) / 100;
  const s = n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return '$' + s;
}
function formatEUR(amount) {
  const n = Math.round(amount * 100) / 100;
  const s = n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return '€' + s;
}
module.exports = { formatUSD, formatEUR };
