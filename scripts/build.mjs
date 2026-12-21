import {copyFileSync, mkdirSync, readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {rollup} from 'rollup';
import {mimeTypeOf} from './http-assets.mjs';

const root = new URL('../', import.meta.url);
const assets = {};
for (const entry of readdirSync(new URL('public/', root), {withFileTypes: true})) {
  const type = entry.isFile() ? mimeTypeOf(entry.name) : null;
  if (!type) continue;
  assets['/' + entry.name] = [type, readFileSync(new URL('public/' + entry.name, root), 'utf8')];
}

const bundle = await rollup({
  input: fileURLToPath(new URL('worker.mjs', import.meta.url)),
  plugins: [{
    name: 'terraco-public-assets',
    resolveId(id) {
      if (id === 'terraco:assets') return '\0terraco:assets';
    },
    load(id) {
      if (id === '\0terraco:assets') return 'export default ' + JSON.stringify(assets);
    }
  }]
});
try {
  await bundle.write({file: fileURLToPath(new URL('dist/server/index.js', root)), format: 'es', inlineDynamicImports: true});
} finally {
  await bundle.close();
}

for (const path of ['.openai/', 'drizzle/meta/']) {
  mkdirSync(new URL('dist/' + path, root), {recursive: true});
}
const migrations = readdirSync(new URL('drizzle/', root)).filter(name => name.endsWith('.sql'));
for (const path of ['.openai/hosting.json', 'drizzle/meta/_journal.json', ...migrations.map(name => 'drizzle/' + name)]) {
  copyFileSync(new URL(path, root), new URL('dist/' + path, root));
}
