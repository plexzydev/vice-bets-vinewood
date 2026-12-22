// Servidor de prueba descartable (puerto 5176): base de prueba y cuentas de prueba, sin tocar la base real ni VW-RP.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
const env = {
  ...process.env,
  VB_SKIP_ENV_FILE: '1', NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '5176',
  DB_PATH: 'data/smoke.db', VWRP_PROVIDER: 'mock', COOKIE_SECURE: 'false',
  SESSION_SECRET: randomBytes(32).toString('hex'),
};
const p = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env, stdio: 'inherit' });
p.on('exit', (c) => process.exit(c ?? 0));
