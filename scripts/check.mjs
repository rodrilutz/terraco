import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';

const run = (label, args) => {
  const result = spawnSync(process.execPath, args, {stdio: 'inherit'});
  if (result.status !== 0) {
    console.error('Falhou em:', label);
    process.exit(result.status ?? 1);
  }
};

const jsIn = (dir, suffix = '.js') =>
  readdirSync(dir).filter(name => name.endsWith(suffix)).sort().map(name => dir + '/' + name);

const syntaxFiles = [
  'api.mjs',
  'api-protection.mjs',
  ...jsIn('public', '.js'),
  ...jsIn('scripts', '.mjs')
];
for (const file of syntaxFiles) {
  run('node --check ' + file, ['--check', file]);
}

const testFiles = jsIn('scripts', '.test.mjs');
run('tests', ['--test', '--test-reporter=dot', ...testFiles]);
run('build', ['scripts/build.mjs']);
run('bundle syntax', ['--check', 'dist/server/index.js']);
console.log('check OK (' + syntaxFiles.length + ' módulos verificados, build atualizado)');
