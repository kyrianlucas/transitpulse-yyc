import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

/**
 * Load the repo-root .env file into process.env.
 * Import this file FIRST in every entry point (index.ts, worker.ts), before anything reads settings.
 * Variables already set in the real environment (e.g. by Docker or CI) win over .env.
 */
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
