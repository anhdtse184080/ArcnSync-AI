import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'node_modules', 'playwright', 'cli.js');
const alternative = process.argv.includes('--alt');
const args = alternative
  ? ['test', 'e2e/specs/destructive.spec.ts', '--grep', '@destructive-alt', '--grep-invert', '@acceptance-path']
  : ['test', 'e2e/specs/destructive.spec.ts', '--grep', '@destructive', '--grep-invert', '@destructive-alt'];
const child = spawn(process.execPath, [cli, ...args], {
  cwd: root,
  env: {
    ...process.env,
    E2E_MANUAL: '',
    E2E_DESTRUCTIVE: '1',
    E2E_DESTRUCTIVE_ALT: alternative ? '1' : '',
  },
  stdio: 'inherit',
});
child.on('exit', (code) => { process.exitCode = code ?? 1; });
