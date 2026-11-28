import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { initializeDatabase } from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import { startReminderScheduler } from './server/services/reminderService.ts';

async function startServer() {
  initializeDatabase();
  startReminderScheduler();

  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // Mount API routes (support both /api/* and proxy-stripped API calls)
  const apiRouter = createApiRouter();
  app.use('/api', apiRouter);
  app.use((req, res, next) => {
    const apiPrefixes = [
      '/health',
      '/auth',
      '/dashboard',
      '/students',
      '/lessons',
      '/homework',
      '/materials',
      '/payments',
      '/notifications',
      '/invite-codes',
      '/reminders',
      '/uploads',
    ];
    const matchesApiPrefix = apiPrefixes.some(
      (prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`)
    );
    if (!matchesApiPrefix) {
      next();
      return;
    }
    const accept = req.headers.accept || '';
    const isHtmlNavigation = req.method === 'GET' && accept.includes('text/html') && !req.headers.authorization;
    if (isHtmlNavigation) {
      next();
      return;
    }
    apiRouter(req, res, next);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
      } else {
        res.status(503).send('Tətbiq qurulumu (dist) hələ tamamlanmayıb.');
      }
    });
  }

  // Global error handler (never leaks stack traces)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Sorğu məlumatları düzgün JSON formatında deyil.' });
      return;
    }
    console.error('Unhandled server error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Serverdə gözlənilməz xəta baş verdi.' });
    }
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DərsYolu server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
