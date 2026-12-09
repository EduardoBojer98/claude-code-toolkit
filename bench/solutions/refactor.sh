cat > money.js <<'J'
function formatMoney(amount, symbol) {
  const n = Math.round(amount * 100) / 100;
  return symbol + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
const formatUSD = a => formatMoney(a, '$');
const formatEUR = a => formatMoney(a, '€');
module.exports = { formatUSD, formatEUR, formatMoney };
J
