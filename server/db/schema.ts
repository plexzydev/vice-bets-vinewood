import type { SqlDriver } from './driver.js';

/** Migraciones en orden. Cada una corre una sola vez (tabla schema_migrations). */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    external_id TEXT NOT NULL UNIQUE,
    account_id TEXT NOT NULL,
    character_id TEXT NOT NULL,
    username TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'admin')),
    disabled INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE wallets (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('deposit', 'withdraw', 'withdraw_refund', 'bet', 'win', 'adjust')),
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
    ref TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX ledger_user ON ledger(user_id, id);
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    ip TEXT,
    user_agent TEXT
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE login_failures (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    first_at INTEGER NOT NULL,
    locked_until INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE fair_seeds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    server_seed TEXT NOT NULL,
    server_seed_hash TEXT NOT NULL,
    client_seed TEXT NOT NULL,
    nonce INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    revealed_at INTEGER
  );
  CREATE UNIQUE INDEX fair_one_active ON fair_seeds(user_id) WHERE active = 1;
  CREATE TABLE bets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    game TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    payout INTEGER NOT NULL DEFAULT 0 CHECK (payout >= 0),
    status TEXT NOT NULL CHECK (status IN ('open', 'settled')),
    seed_id INTEGER NOT NULL REFERENCES fair_seeds(id),
    nonce INTEGER NOT NULL,
    rtp_bps INTEGER NOT NULL,
    params TEXT NOT NULL,
    result TEXT,
    state TEXT,
    version INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    settled_at INTEGER
  );
  CREATE UNIQUE INDEX bets_one_open ON bets(user_id, game) WHERE status = 'open';
  CREATE INDEX bets_user ON bets(user_id, id);
  CREATE INDEX bets_game ON bets(game, status);
  CREATE INDEX bets_settled ON bets(settled_at);
  CREATE TABLE game_settings (
    game TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL,
    min_bet INTEGER NOT NULL,
    max_bet INTEGER NOT NULL,
    max_payout INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    updated_by INTEGER
  );
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    before_json TEXT,
    after_json TEXT,
    ip TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('deposit', 'withdraw')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'failed')),
    idempotency_key TEXT NOT NULL UNIQUE,
    provider_ref TEXT,
    approval_url TEXT,
    error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX transfers_user ON transfers(user_id, id);
  CREATE TABLE mock_accounts (
    username TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    account_id TEXT NOT NULL,
    character_id TEXT NOT NULL,
    character_name TEXT NOT NULL,
    bank_balance INTEGER NOT NULL CHECK (bank_balance >= 0)
  );
  CREATE TABLE mock_ops (
    idempotency_key TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    amount INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  `,
  // 2: personajes de cada cuenta de VW-RP, ingreso pendiente de elegir personaje y Discord del jugador (para el admin)
  `
  ALTER TABLE users ADD COLUMN discord_id TEXT;
  CREATE TABLE account_characters (
    account_id TEXT NOT NULL,
    character_id TEXT NOT NULL,
    name TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, character_id)
  );
  CREATE TABLE pending_logins (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    username TEXT NOT NULL,
    discord_id TEXT,
    expires_at INTEGER NOT NULL
  );
  `,
  // 3: perfil del jugador (apariencia, tag, privacidad), membresías VIP dadas por el staff y juegos solo para VIP
  `
  CREATE TABLE profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    tag TEXT,
    bio TEXT,
    accent TEXT NOT NULL DEFAULT 'verde',
    emblem TEXT NOT NULL DEFAULT 'iniciales',
    frame TEXT NOT NULL DEFAULT 'ninguno',
    hide_name INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE vip_grants (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 5),
    expires_at INTEGER NOT NULL,
    granted_by INTEGER NOT NULL,
    note TEXT,
    created_at INTEGER NOT NULL
  );
  ALTER TABLE game_settings ADD COLUMN min_vip INTEGER NOT NULL DEFAULT 0;
  `,
  // 4: foto y portada del perfil, estado, juegos favoritos, degradado; tienda de pases VIP (movimiento 'shop')
  `
  CREATE TABLE ledger_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('deposit', 'withdraw', 'withdraw_refund', 'bet', 'win', 'adjust', 'shop')),
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
    ref TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  INSERT INTO ledger_new (id, user_id, kind, amount, balance_after, ref, created_at) SELECT id, user_id, kind, amount, balance_after, ref, created_at FROM ledger;
  DROP TABLE ledger;
  ALTER TABLE ledger_new RENAME TO ledger;
  CREATE INDEX ledger_user ON ledger(user_id, id);
  ALTER TABLE profiles ADD COLUMN accent2 TEXT;
  ALTER TABLE profiles ADD COLUMN avatar_id TEXT;
  ALTER TABLE profiles ADD COLUMN banner_id TEXT;
  ALTER TABLE profiles ADD COLUMN status TEXT;
  ALTER TABLE profiles ADD COLUMN status_until INTEGER;
  ALTER TABLE profiles ADD COLUMN favorites TEXT;
  CREATE TABLE media (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('avatar', 'banner')),
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX media_user ON media(user_id, kind);
  CREATE TABLE vip_prices (
    level INTEGER PRIMARY KEY CHECK (level BETWEEN 1 AND 5),
    price INTEGER NOT NULL CHECK (price > 0),
    days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 365)
  );
  INSERT INTO vip_prices (level, price, days) VALUES (1, 250000, 30), (2, 1000000, 30), (3, 3000000, 30), (4, 8000000, 30), (5, 20000000, 30);
  `,
  // 5: aceptación de las normas del perfil (versión y fecha)
  `
  ALTER TABLE profiles ADD COLUMN rules_version INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE profiles ADD COLUMN rules_at INTEGER;
  `,
  // 6: perfil privado (no aparece en Jugadores ni se puede abrir)
  `
  ALTER TABLE profiles ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
  `,
  // 7: patrocinios (negocios y personajes de VW-RP). Los carga el staff desde Administración.
  `
  CREATE TABLE sponsors (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    tagline TEXT,
    body TEXT,
    location TEXT,
    logo_id TEXT,
    visible INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE sponsor_media (
    id TEXT PRIMARY KEY,
    sponsor_id INTEGER NOT NULL REFERENCES sponsors(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('logo', 'image')),
    position INTEGER NOT NULL DEFAULT 0,
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX sponsor_media_by ON sponsor_media(sponsor_id, kind, position);
  `,
  // 8: pases VIP a la décima parte. Queda en el registro de auditoría.
  `
  INSERT INTO audit_log (actor_id, action, target, before_json, after_json, ip, created_at)
    SELECT NULL, 'tienda.precios', 'vip_prices',
      (SELECT json_group_array(json_object('level', level, 'price', price, 'days', days)) FROM vip_prices),
      '[{"level":1,"price":25000,"days":30},{"level":2,"price":100000,"days":30},{"level":3,"price":300000,"days":30},{"level":4,"price":800000,"days":30},{"level":5,"price":2000000,"days":30}]',
      NULL, CAST(strftime('%s', 'now') AS INTEGER) * 1000;
  UPDATE vip_prices SET price = CASE level WHEN 1 THEN 25000 WHEN 2 THEN 100000 WHEN 3 THEN 300000 WHEN 4 THEN 800000 WHEN 5 THEN 2000000 ELSE price END, days = 30;
  `,
  // 9: link del patrocinio (solo https), lo carga el staff.
  `
  ALTER TABLE sponsors ADD COLUMN link TEXT;
  `,
  // 10: descripción del link del patrocinio (se muestra junto al botón).
  `
  ALTER TABLE sponsors ADD COLUMN link_text TEXT;
  `,
  // 11: soporte. Consultas de los jugadores y mensajes (con notas internas del staff que el jugador no ve).
  `
  CREATE TABLE support_tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    category TEXT NOT NULL,
    subject TEXT NOT NULL,
    bet_id INTEGER REFERENCES bets(id),
    status TEXT NOT NULL DEFAULT 'abierto' CHECK (status IN ('abierto', 'respondido', 'cerrado')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_user_at INTEGER NOT NULL DEFAULT 0,
    last_staff_at INTEGER NOT NULL DEFAULT 0,
    user_seen_at INTEGER NOT NULL DEFAULT 0,
    staff_seen_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX support_tickets_user ON support_tickets (user_id, updated_at);
  CREATE INDEX support_tickets_status ON support_tickets (status, updated_at);
  CREATE TABLE support_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL REFERENCES support_tickets(id),
    author_id INTEGER NOT NULL REFERENCES users(id),
    from_staff INTEGER NOT NULL DEFAULT 0,
    internal INTEGER NOT NULL DEFAULT 0,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX support_messages_ticket ON support_messages (ticket_id, id);
  `,
  // 12: secciones de la página del patrocinio (título, texto e imagen). La imagen de una sección va en sponsor_media con section_id.
  `
  CREATE TABLE sponsor_sections (
    id INTEGER PRIMARY KEY,
    sponsor_id INTEGER NOT NULL REFERENCES sponsors(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    title TEXT,
    body TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX sponsor_sections_by ON sponsor_sections (sponsor_id, position);
  ALTER TABLE sponsor_media ADD COLUMN section_id INTEGER;
  `,
  // 13: el texto principal del patrocinio pasa a ser su primera sección (así se le puede poner título e imagen y moverlo).
  `
  INSERT INTO sponsor_sections (sponsor_id, position, title, body, created_at, updated_at)
    SELECT id, 0, NULL, body, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000
    FROM sponsors WHERE body IS NOT NULL AND trim(body) <> '';
  UPDATE sponsors SET body = NULL WHERE body IS NOT NULL;
  `,
  // 14: bot de Discord. Saldo de bono (solo para apostar, no se retira), vinculación con Discord,
  // bono por vincular (uno por cuenta de VW-RP y uno por cuenta de Discord) y avisos para el bot.
  `
  ALTER TABLE wallets ADD COLUMN bonus INTEGER NOT NULL DEFAULT 0 CHECK (bonus >= 0);
  CREATE TABLE bonus_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('link_bonus', 'bet', 'adjust')),
    amount INTEGER NOT NULL,
    bonus_after INTEGER NOT NULL,
    ref TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX bonus_ledger_user ON bonus_ledger (user_id, id);
  CREATE TABLE discord_links (
    discord_id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
    discord_name TEXT,
    notify INTEGER NOT NULL DEFAULT 1,
    linked_at INTEGER NOT NULL
  );
  CREATE TABLE discord_link_codes (
    code_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX discord_link_codes_user ON discord_link_codes (user_id);
  CREATE TABLE link_bonus_claims (
    account_id TEXT PRIMARY KEY,
    discord_id TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    amount INTEGER NOT NULL,
    claimed_at INTEGER NOT NULL
  );
  CREATE TABLE bot_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    user_id INTEGER,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE bot_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
  // 15: cada consulta de soporte tiene su hilo en el canal de soporte de Discord (lo crea el bot).
  `
  ALTER TABLE support_tickets ADD COLUMN discord_thread_id TEXT;
  `,
  // 16: retiros con aprobación del staff: cuenta Fleeca de destino, revisión por monto, quién aprobó, consulta asociada
  // y retiros de prueba (no mueven dinero). Los mensajes automáticos de soporte llevan system = 1.
  `
  ALTER TABLE transfers ADD COLUMN fleeca TEXT;
  ALTER TABLE transfers ADD COLUMN review INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE transfers ADD COLUMN approved_by INTEGER REFERENCES users(id);
  ALTER TABLE transfers ADD COLUMN approved_at INTEGER;
  ALTER TABLE transfers ADD COLUMN ticket_id INTEGER REFERENCES support_tickets(id);
  ALTER TABLE transfers ADD COLUMN test INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE support_messages ADD COLUMN system INTEGER NOT NULL DEFAULT 0;
  `,
];

export async function migrate(db: SqlDriver): Promise<void> {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const done = new Set((await db.all<{ version: number }>('SELECT version FROM schema_migrations')).map((r) => r.version));
  for (let i = 0; i < MIGRATIONS.length; i++) {
    if (done.has(i + 1)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(MIGRATIONS[i]);
      await tx.run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [i + 1, Date.now()]);
    });
  }
}
