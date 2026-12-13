const http = require('http'); const fs = require('fs');
let n = 0;
http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    fs.appendFileSync('/tmp/emails.jsonl', body.replace(/\n/g, ' ') + '\n');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: `mock_${++n}` }));
  });
}).listen(3999, () => console.log('mock resend on 3999'));
