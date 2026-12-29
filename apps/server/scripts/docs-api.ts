/** Genera docs/API.md y docs/openapi.json. Uso: npm run docs:api */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import '../src/app.js';
import { crearMarkdown } from '../src/documentacion/markdown.js';
import { crearDocumento } from '../src/documentacion/openapi.js';
import { RAIZ } from '../src/entorno.js';

writeFileSync(path.join(RAIZ, 'docs/API.md'), crearMarkdown());
writeFileSync(path.join(RAIZ, 'docs/openapi.json'), JSON.stringify(crearDocumento(), null, 2) + '\n');
console.log('Listo: docs/API.md y docs/openapi.json');
