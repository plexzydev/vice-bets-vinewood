// Crea web/.env la primera vez, con secretos aleatorios y dos cuentas de prueba (jugador y administrador).
// Las contraseñas se muestran una sola vez y en .env solo queda su hash scrypt.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, scryptSync } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = resolve(root, '.env');
if (existsSync(envPath)) process.exit(0);

const N = 1 << 17, R = 8, P = 1;
const hash = (pw) => {
  const salt = randomBytes(16);
  const key = scryptSync(pw.normalize('NFKC'), salt, 32, { N, r: R, p: P, maxmem: 256 * 1024 * 1024 });
  return ['scrypt', N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
};
const pw = () => randomBytes(9).toString('base64url');
const demoPw = pw();
const adminPw = pw();

const values = {
  SESSION_SECRET: randomBytes(48).toString('base64url'),
  MOCK_ACCOUNTS: `"demo|${hash(demoPw)}|Tomás Ríos|250000;admin|${hash(adminPw)}|Valentina Sosa|1000000"`,
  ADMIN_ACCOUNT_IDS: 'mock-2',
};
const lines = readFileSync(resolve(root, '.env.example'), 'utf8')
  .split('\n')
  .map((line) => {
    const key = line.split('=')[0];
    return key in values && line.startsWith(key + '=') ? `${key}=${values[key]}` : line;
  });
writeFileSync(envPath, lines.join('\n'), { mode: 0o600 });

console.log(`
  Se creó web/.env con secretos nuevos y estas cuentas de prueba (anotalas: no se vuelven a mostrar):

    Jugador:        demo  / ${demoPw}
    Administrador:  admin / ${adminPw}

  Si las perdés, borrá web/.env y corré otra vez npm run dev.
`);
