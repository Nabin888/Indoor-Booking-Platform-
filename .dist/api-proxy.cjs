const http = require('node:http');
const target = process.argv[2];
if (!/^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(target ?? '')) throw new Error('Expected a private WSL adapter address.');
const server = http.createServer((request, response) => {
  const upstream = http.request({ hostname: target, port: 3002, method: request.method, path: request.url, headers: request.headers, timeout: 30000 }, incoming => {
    response.writeHead(incoming.statusCode, incoming.headers);
    incoming.pipe(response);
  });
  upstream.on('error', () => {
    if (!response.headersSent) response.writeHead(503, {'Content-Type':'application/json'});
    response.end(JSON.stringify({success:false,error:{message:'The local API is starting. Try again shortly.'}}));
  });
  upstream.on('timeout', () => upstream.destroy());
  response.on('close', () => upstream.destroy());
  request.pipe(upstream);
});
server.listen(3001, '0.0.0.0', () => console.log('Kheldim API available on Windows port 3001. Database services remain on WSL loopback.'));
process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
