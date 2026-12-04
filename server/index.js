import { createApp } from './app.js';
import { config } from './config.js';

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(
    `[van-explorer] ${config.env} server listening on http://localhost:${config.port}`
  );
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[van-explorer] port ${config.port} is already in use`);
    process.exit(1);
  }
  console.error('[van-explorer] server error:', err);
  process.exit(1);
});

function shutdown(signal) {
  console.log(`[van-explorer] ${signal} received, shutting down`);
  server.close(() => process.exit(0));
  // Force-exit if connections refuse to drain.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));