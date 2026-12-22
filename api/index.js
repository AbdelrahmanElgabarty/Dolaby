const { waitUntil } = require('../backend/node_modules/@vercel/functions');
const { createApp } = require('../backend/dist/src/app');
const { createPgPool } = require('../backend/dist/src/repositories/implementations/pg/PgClient');
const { runPgMigrations } = require('../backend/dist/src/repositories/implementations/pg/migrations/001_init');
const { SystemClock } = require('../backend/dist/src/domain/Clock');

let initPromise = null;

async function getApp() {
  if (!initPromise) {
    initPromise = (async () => {
      if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL is not set in Vercel Environment Variables.');
      }
      if (!process.env.JWT_SECRET) {
        throw new Error('JWT_SECRET is not set in Vercel Environment Variables.');
      }

      const pg = createPgPool(process.env.DATABASE_URL, process.env.PG_SSL !== 'false');
      await runPgMigrations(pg);

      const app = createApp({
        pg,
        clock: new SystemClock(),
      });
      return app;
    })().catch((err) => {
      // Reset cached promise on failure so the next invocation retries cleanly.
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

function shouldPumpPhotoWorker(req) {
  const method = (req.method || '').toUpperCase();
  const urlPath = (req.url || '').split('?')[0];
  if (method === 'POST' && /^\/items\/\d+\/photo$/.test(urlPath)) return true;
  if (method === 'GET' && /^\/items(\/\d+)?$/.test(urlPath)) return true;
  return false;
}

module.exports = async (req, res) => {
  try {
    const app = await getApp();

    if (shouldPumpPhotoWorker(req) && app.locals.mediaWorker) {
      const worker = app.locals.mediaWorker;
      res.on('finish', () => {
        try {
          const drain = worker.trigger().catch((err) => {
            console.error('Photo worker drain error:', err);
          });
          waitUntil(drain);
        } catch (err) {
          console.error('waitUntil photo worker error:', err);
        }
      });
    }

    return app(req, res);
  } catch (err) {
    console.error('Vercel serverless API error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: {
            message: err && err.message ? err.message : 'Internal server error',
          },
        })
      );
    }
  }
};
