/**
 * Build src/client.jsx into the DSH client module format at lib/client.js.
 * Ant Design and @ant-design/icons are bundled; React stays external.
 */
import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const result = await build({
  absWorkingDir: root,
  entryPoints: ['src/client.jsx'],
  bundle: true,
  minify: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2019'],
  jsx: 'transform',
  external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client'],
  loader: { '.svg': 'dataurl', '.png': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
  write: false,
  logLevel: 'warning',
});
const code = result.outputFiles[0].text;
const wrapped = [
  'window.__ModuleLoader__.load({',
  "  id: 'dsh-subagent-suite',",
  '  factory(require) {',
  '    var module = { exports: {} };',
  '    var exports = module.exports;',
  code,
  '    return module.exports && module.exports.default ? module.exports.default : module.exports;',
  '  },',
  '});',
  '',
].join('\n');
await writeFile(join(root, 'lib', 'client.js'), wrapped, 'utf8');
console.log('built lib/client.js', wrapped.length, 'bytes');
