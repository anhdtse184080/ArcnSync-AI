import { promises as fs } from 'node:fs';
import path from 'node:path';
import { env, credentials } from '../support/env.js';
import { paceAuthLogin } from '../support/auth-pacing.js';

const projectId = '09fbcc50-e81a-420e-b633-e27522375458';
const root = path.resolve('e2e/test-data');
const request = async (method: string, endpoint: string, token: string, body?: BodyInit, headers: Record<string, string> = {}) =>
  fetch(new URL(endpoint, env.apiURL), { method, headers: { Authorization: `Bearer ${token}`, ...headers }, body, signal: AbortSignal.timeout(15_000) });
const readJson = async <T>(response: Response): Promise<T> => response.json() as Promise<T>;

await paceAuthLogin();
const login = await fetch(new URL('/auth/login', env.apiURL), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials('designer')), signal: AbortSignal.timeout(15_000) });
if (!login.ok) throw new Error(`Designer login HTTP ${login.status}`);
const { accessToken } = await readJson<{ accessToken: string }>(login);
const beforeResponse = await request('GET', `/projects/${projectId}/design-versions?versionType=LAYOUT_2D`, accessToken);
const before = await readJson<{ items: Array<{ id: string; versionNo: number; status: string; versionType: string }> }>(beforeResponse);
let uploadStatus = 200;
let uploadBody = '';
if (!before.items.length) {
  const form = new FormData();
  form.set('title', 'E2E-Layout probe');
  form.set('wallHeight', '3');
  form.set('file', new Blob([await fs.readFile(path.join(root, 'sample.dxf'))], { type: 'application/dxf' }), 'sample.dxf');
  const upload = await request('POST', `/projects/${projectId}/design-versions`, accessToken, form);
  uploadStatus = upload.status;
  uploadBody = await upload.text();
}
if (uploadStatus < 200 || uploadStatus >= 300) {
  console.log(`UPLOAD_HTTP=${uploadStatus}`);
  console.log(`UPLOAD_BODY=${uploadBody}`);
  process.exitCode = 1;
} else {
  console.log(`UPLOAD_HTTP=${before.items.length ? 'SKIPPED_EXISTING_VERSION' : uploadStatus}`);
  if (uploadBody) console.log(`UPLOAD_VERSION_ID=${(JSON.parse(uploadBody) as { id: string }).id}`);
  const versions = await readJson<{ items: Array<{ id: string; versionNo: number; status: string; versionType: string }> }>(await request('GET', `/projects/${projectId}/design-versions?versionType=LAYOUT_2D`, accessToken));
  const details = await Promise.all(versions.items.map(async (v) => readJson<{ id: string; warnings?: string[]; scene?: { warnings?: string[]; rooms?: unknown[] }; elements?: Array<{ id: string; blockName?: string; category?: unknown }> }>(await request('GET', `/design-versions/${v.id}`, accessToken))));
  const elements = details.flatMap((d) => d.elements ?? []);
  console.log(`VERSIONS=${versions.items.length}`);
  console.log(`ELEMENTS=${elements.length}`);
  const rows: Array<{ elementId: string; block: string; options: number }> = [];
  for (const element of elements) {
    const response = await request('GET', `/design-elements/${element.id}/product-options?limit=100`, accessToken);
    const options = await readJson<{ items?: unknown[] }>(response);
    rows.push({ elementId: element.id, block: element.blockName ?? 'unknown', options: options.items?.length ?? 0 });
  }
  console.table(rows);
  console.log(`WARNINGS=${JSON.stringify(details.flatMap((d) => [...(d.warnings ?? []), ...(d.scene?.warnings ?? [])]))}`);
  const rooms = details.reduce((n, d) => n + (d.scene?.rooms?.length ?? 0), 0);
  console.log(`ROOMS=${rooms}`); console.log(`SCENE_SHAPE=${JSON.stringify(details.map(d => ({keys:Object.keys(d), sceneKeys:Object.keys(d.scene ?? {}), floors:(d as any).floors?.map((f:any)=>({keys:Object.keys(f), sceneKeys:Object.keys(f.scene ?? {}), rooms:f.scene?.rooms?.length}))})))}`);
  console.log(`OPTIONS_TOTAL=${rows.reduce((n, r) => n + r.options, 0)}`);
}

for (const file of ['invalid.dxf', 'not-dxf.bin']) {
  const bad = new FormData();
  bad.set('title', `E2E-invalid-${file}`);
  bad.set('revisionType', 'MINOR');
  bad.set('file', new Blob([await fs.readFile(path.join(root, file))], { type: file.endsWith('.bin') ? 'application/octet-stream' : 'application/dxf' }), file);
  const result = await request('POST', `/projects/${projectId}/design-versions`, accessToken, bad);
  console.log(`INVALID_${file}_HTTP=${result.status}`);
  console.log(`INVALID_${file}_BODY=${await result.text()}`);
}
