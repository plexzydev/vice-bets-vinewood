import { loadConfig, ConfigError } from './config.js';
import { buildApp } from './app.js';

process.removeAllListeners('warning'); // oculta el aviso "SQLite is experimental" de Node 22

async function main() {
  let cfg;
  try {
    cfg = loadConfig();
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(`\n  Error de configuración: ${e.message}\n`);
      process.exit(1);
    }
    throw e;
  }
  const app = await buildApp(cfg, { vite: cfg.env === 'development' && process.env.VB_NO_VITE !== '1' });
  await app.listen({ host: cfg.host, port: cfg.port });
  console.log(`\n  Vices Bets en ${cfg.publicOrigin}  (${cfg.env}, proveedor VW-RP: ${cfg.provider})\n`);
  const stop = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main();
