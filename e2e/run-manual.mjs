import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'node_modules', 'playwright', 'cli.js');
const child = spawn(process.execPath, [cli, 'test'], {
  cwd: root,
  env: { ...process.env, E2E_MANUAL: '1' },
  stdio: 'inherit',
});
child.on('exit', (code) => { process.exitCode = code ?? 1; });
