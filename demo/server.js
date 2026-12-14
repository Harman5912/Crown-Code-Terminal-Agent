const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3000;
const server = http.createServer((req, res) => {
  const file = path.join(__dirname, 'index.html');
  const content = fs.readFileSync(file, 'utf-8');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(content);
});

server.listen(PORT, () => {
  console.log('Crown Code website live at http://localhost:' + PORT);
});
