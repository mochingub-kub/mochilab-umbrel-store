import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { StoreCore } from './store-core.mjs';
export { sha256 } from './store-core.mjs';

const schema=readFileSync(new URL('./schema.sql',import.meta.url),'utf8');

export class Store extends StoreCore {
  constructor(file,initialRules,{readonly=false}={}) {
    super(new DatabaseSync(file,{readOnly:readonly}));
    this.db.exec('PRAGMA busy_timeout=5000');
    if(readonly) return;
    this.db.exec('PRAGMA journal_mode=WAL');
    this.initialize(schema,initialRules);
  }
}
