import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';

// Pages are built ahead of time from Notion; only /api/rebuild runs on demand.
export default defineConfig({
  output: 'static',
  adapter: vercel(),
});
