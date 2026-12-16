import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const directory = dirname(fileURLToPath(import.meta.url));
const root = join(directory, '../../client/app/dist');
const assets = {};
function collect(folder, prefix = '') {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) collect(join(folder, entry.name), name);
    else assets[name] = readFileSync(join(folder, entry.name)).toString('base64');
  }
}
collect(root);
writeFileSync(join(directory, 'assets.generated.js'), `export const assets = ${JSON.stringify(assets)};\n`);
