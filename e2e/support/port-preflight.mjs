import net from 'node:net';
import { execFileSync } from 'node:child_process';

const port = 5173;
const server = net.createServer();

server.once('error', (error) => {
  if (error.code !== 'EADDRINUSE') {
    console.error(`[e2e preflight] Cannot check port ${port}: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  let owner = 'process unknown';
  try {
    const output = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
    const row = output.split(/\r?\n/).find((line) => line.includes(`:${port}`) && /LISTENING/i.test(line));
    const pid = row?.trim().split(/\s+/).at(-1);
    if (pid && /^\d+$/.test(pid)) {
      let image = 'image unknown';
      try {
        image = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' }).trim().split(',')[0]?.replaceAll('"', '') || image;
      } catch { /* Keep the PID when process details are unavailable. */ }
      owner = `${image}, PID ${pid}`;
    }
  } catch { /* netstat may be unavailable in a restricted environment. */ }

  console.error(`[e2e preflight] Port ${port} is already occupied by ${owner}; stop that process before starting the E2E webServer.`);
  process.exitCode = 1;
});

server.listen(port, '127.0.0.1', () => {
  server.close(() => console.log(`[e2e preflight] Port ${port} is free.`));
});
