// Regenerates spec.js from ../openapi.yaml so api.html also works from file:// (no fetch needed).
import { readFileSync, writeFileSync } from 'node:fs';
const yaml = readFileSync(new URL('../openapi.yaml', import.meta.url), 'utf8');
writeFileSync(new URL('./spec.js', import.meta.url),
  `// GENERATED from docs/openapi.yaml - edit that file, then run: node docs/site/build-spec.mjs\nwindow.OPENAPI_YAML = ${JSON.stringify(yaml)};\n`);
