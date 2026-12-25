import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {copyDevConfig} from '../deploy/copy-dev/vite-config.mjs';

function withEnv(app, transform, body) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const envDir = path.join(root, '.local/copy-dev', app);
  const envFile = path.join(envDir, '.env');
  const original = {existsSync: fs.existsSync, readdirSync: fs.readdirSync, readFileSync: fs.readFileSync};
  let contents = original.readFileSync(path.join(root, 'deploy/copy-dev', app + '.env.example'), 'utf8');
  contents = transform(contents);
  fs.existsSync = value => String(value) === envFile || original.existsSync(value);
  fs.readdirSync = value => String(value) === envDir ? ['.env'] : original.readdirSync(value);
  fs.readFileSync = (value, ...args) => String(value) === envFile ? contents : original.readFileSync(value, ...args);
  try {body();} finally {Object.assign(fs, original);}
}

test('both applications use isolated env/cache/output and strict loopback ports', () => {
  for (const [app, port] of [['web-a', 15173], ['web-b', 15174]]) {
    withEnv(app, text => text, () => {
      const value = copyDevConfig(app, {mode: 'copy-dev'});
      assert.equal(value.server.port, port);
      assert.equal(value.server.host, '127.0.0.1');
      assert.equal(value.server.strictPort, true);
      assert.match(value.envDir, /\.local[\\/]copy-dev/);
      assert.match(value.build.outDir, /\.runtime[\\/]copy-dev/);
      assert.equal(value.build.emptyOutDir, false);
      assert.ok(value.server.fs.deny.includes('**/.local/**'));
      assert.ok(value.server.fs.allow.includes(value.cacheDir));
    });
  }
});
test('legacy IAM endpoint and duplicate env keys are rejected', () => {
  for (const transform of [text => text.replace('18080', '8080'), text => text + '\nVITE_API_URL=http://localhost:3001\n']) {
    withEnv('web-a', transform, () => assert.throws(() => copyDevConfig('web-a', {mode: 'copy-dev'})));
  }
});
test('unreviewed mode is rejected before any env reads', () => {
  assert.throws(() => copyDevConfig('web-a', {mode: 'development'}));
});
