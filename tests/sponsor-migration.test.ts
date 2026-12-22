import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteDriver } from '../server/db/driver.js';
import { migrate } from '../server/db/schema.js';

describe('migración 13: el texto principal pasa a ser una sección', () => {
  it('mueve el texto a la primera sección, antes de las que ya había, y lo saca del patrocinio', async () => {
    const d = new SqliteDriver(join(mkdtempSync(join(tmpdir(), 'vices-')), 'mig.db'));
    await migrate(d);
    await d.run('DELETE FROM schema_migrations WHERE version = 13');
    await d.run("INSERT INTO sponsors (id, slug, name, body, visible, position, created_at, updated_at) VALUES (1, 'a', 'A', 'Primer párrafo.\n\nSegundo.', 1, 1, 0, 0)");
    await d.run("INSERT INTO sponsors (id, slug, name, body, visible, position, created_at, updated_at) VALUES (2, 'b', 'B', '   ', 1, 2, 0, 0)");
    await d.run("INSERT INTO sponsor_sections (sponsor_id, position, title, body, created_at, updated_at) VALUES (1, 1, 'Ya estaba', NULL, 0, 0)");
    await migrate(d);
    const secs = await d.all<{ sponsor_id: number; title: string | null; body: string | null }>('SELECT sponsor_id, title, body FROM sponsor_sections ORDER BY sponsor_id, position, id');
    expect(secs).toEqual([
      { sponsor_id: 1, title: null, body: 'Primer párrafo.\n\nSegundo.' },
      { sponsor_id: 1, title: 'Ya estaba', body: null },
    ]);
    expect((await d.all<{ body: string | null }>('SELECT body FROM sponsors')).every((r) => r.body === null)).toBe(true);
    await d.close();
  });
});
