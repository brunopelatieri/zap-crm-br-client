// ============================================================
// Version — read from package.json, the single source of truth.
//
// Both the compiled entry (dist/index.js) and the sources (src/, in
// tests) sit one level below package.json, and so does the entry
// point inside the .mcpb bundle (dist/ next to package.json).
// ============================================================

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export const PACKAGE = require('../package.json') as {
  name: string;
  version: string;
};

export const VERSION: string = PACKAGE.version;
