/* eslint-disable @typescript-eslint/no-require-imports -- Metro loads this configuration as CommonJS. */
const { getDefaultConfig } = require('expo/metro-config');
const http = require('node:http');

const config = getDefaultConfig(__dirname);
const enhance = config.server.enhanceMiddleware;

// Local development API traffic follows the same host/tunnel as Metro.
// PostgreSQL/Redis and the Nest API do not need to be exposed on the phone's network.
config.server.enhanceMiddleware = (middleware, server) => {
  const next = enhance ? enhance(middleware, server) : middleware;
  return (request, response, nextHandler) => {
    if (!/^\/api\/(?:v1|docs)(?:\/|\?|$)/.test(request.url ?? ''))
      return next(request, response, nextHandler);
    const upstream = http.request(
      {
        hostname: '127.0.0.1',
        port: 3001,
        method: request.method,
        path: request.url,
        headers: request.headers,
        timeout: 30000,
      },
      (incoming) => {
        response.writeHead(incoming.statusCode, {
          ...incoming.headers,
          'X-Kheldim-Dev-Proxy': '1',
        });
        incoming.pipe(response);
      },
    );
    upstream.on('error', () => {
      if (response.headersSent) return response.destroy();
      response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(
        JSON.stringify({
          success: false,
          error: { message: 'The booking server is unavailable. Start the local API and retry.' },
        }),
      );
    });
    upstream.on('timeout', () => upstream.destroy());
    request.on('aborted', () => upstream.destroy());
    response.on('close', () => {
      if (!response.writableEnded) upstream.destroy();
    });
    request.pipe(upstream);
  };
};

module.exports = config;
