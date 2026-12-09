const http = require('http');
const { listNotes } = require('./store');
const PORT = Number(process.env.PORT) || 8080;
http.createServer((req, res) => {
  if (req.url === '/notes') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(listNotes())); }
  res.statusCode = 404; res.end();
}).listen(PORT, () => console.log(`listening on ${PORT}`));
