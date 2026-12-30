import {eveFacts,EveOverlapError,EVE_BARCODES,EVE_CHANNEL} from './eve.mjs';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { calculate, aggregate, DEFAULT_RULES, validateSalesReversals, CHANNELS, ZORT_CHANNELS, channelFor } from '../review-20261112/test-source/lib/engine.mjs';
import { readZortCatalog } from './catalog.mjs';
import { SKU_MASTER } from '../review-20261112/test-source/lib/sku-master.mjs';
import { parseSalesFile, applyShippingBasis, explainReversalError } from './sales-file.mjs';
import { validateHistory } from '../review-20261112/test-source/lib/history.mjs';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
// The current TikTok export uses this payment status. Saved rules can override it.
const tiktokUnpaid={channel:'TikTok',status:'ค้างชำระ',group:'Pending Payment',gross:1,sales:0,cancelled:0,stock:0};
function liveStatusRules(rules) {
  if (rules.statuses.some(row=>row.channel===tiktokUnpaid.channel&&row.status===tiktokUnpaid.status)) return rules;
  return {...rules,statuses:[...rules.statuses,tiktokUnpaid]};
}

// Facebook ZORT status "รอโอน" (owner, 2026-12-15): the customer has paid and the goods wait to be
// transferred out of the warehouse (no carrier called yet). It is a sale. ZORT keeps payment and
// order status apart; this status is the order status. v0.3.19 wrongly made it unpaid.
// Migrate only the two known defaults, once. An owner who sets another value later keeps that choice.
export const FACEBOOK_TRANSFER_MIGRATION='facebook-transfer-paid-awaiting-dispatch';
const legacyFacebookTransfer={channel:'Facebook',status:'รอโอน',group:'Sales Active',gross:1,sales:1,cancelled:0,stock:1};
const unpaidFacebookTransfer={channel:'Facebook',status:'รอโอน',group:'Pending Payment',gross:1,sales:0,cancelled:0,stock:0};
const paidFacebookTransfer={channel:'Facebook',status:'รอโอน',group:'Sales Active',gross:1,sales:1,cancelled:0,stock:0};
export function migrateStatusRules(rules) {
  const done=Array.isArray(rules.statusMigrations)?rules.statusMigrations:[];
  if (done.includes(FACEBOOK_TRANSFER_MIGRATION)) return null;
  return {...rules,statusMigrations:[...done.filter(id=>id!=='facebook-transfer-unpaid'),FACEBOOK_TRANSFER_MIGRATION],
    statuses:rules.statuses.map(row=>isDeepStrictEqual(row,legacyFacebookTransfer)||isDeepStrictEqual(row,unpaidFacebookTransfer)?{...paidFacebookTransfer}:row)};
}

// LINE became a ZORT sales channel in v0.3.24 (owner, 2026-12-16). Saved rules get the same ZORT
// status rows as Facebook, once. Rows that the owner already set for LINE stay as they are.
export const LINE_CHANNEL_MIGRATION='line-channel-statuses';
export function migrateLineStatuses(rules) {
  const done=Array.isArray(rules.statusMigrations)?rules.statusMigrations:[];
  if (done.includes(LINE_CHANNEL_MIGRATION)) return null;
  const has=new Set(rules.statuses.filter(row=>row.channel==='LINE').map(row=>row.status));
  const added=DEFAULT_RULES.statuses.filter(row=>row.channel==='LINE'&&!has.has(row.status)).map(row=>({...row}));
  return {...rules,statusMigrations:[...done,LINE_CHANNEL_MIGRATION],statuses:[...rules.statuses,...added]};
}

function groups(rows, key) {
  const map = new Map();
  for (const row of rows) {
    const id = key(row);
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(row);
  }
  return map;
}

function validateRules(rules) {
  if (rules?.zortSalesBasis!==undefined && !['legacy-document','exclude-customer-shipping'].includes(rules.zortSalesBasis)) {
    throw new Error('Invalid ZORT sales basis');
  }
  if (!Array.isArray(rules?.mappings) || !Array.isArray(rules.statuses) ||
      rules.mappings.length>500 || rules.statuses.length>200) throw new Error('Invalid rules');
  const types = ['Direct SKU','Gift SKU','Gift Alias','Bundle Component','Stock Adjustment'];
  const nonempty = value=>typeof value==='string'&&!!value.trim();
  const unique = (seen,key) => {
    const value=JSON.stringify(key);
    if (seen.has(value)) throw new Error('Duplicate rule');
    seen.add(value);
  };
  const mappings=new Set();
  for (const item of rules.mappings) {
    if (!item || !CHANNELS.includes(item.channel) || !nonempty(item.parent) || !nonempty(item.component) ||
        !Number.isInteger(item.multiplier) || item.multiplier<1 || item.multiplier>100 ||
        !types.includes(item.type) || typeof item.active!=='boolean') throw new Error('Invalid SKU mapping');
    unique(mappings,[item.channel,item.parent,item.component]);
  }
  const statuses=new Set();
  for (const item of rules.statuses) {
    if (!item || ![...CHANNELS,'Other'].includes(item.channel) || !nonempty(item.status) || !nonempty(item.group) ||
        ['gross','sales','cancelled','stock'].some(key=>![0,1].includes(item[key]))) throw new Error('Invalid order status');
    unique(statuses,[item.channel,item.status]);
  }
  return validateSalesReversals(rules);
}

export class StoreCore {
  constructor(db) { this.db = db; }

  initialize(schema, initialRules = DEFAULT_RULES) {
    this.db.exec(schema);
    this.write(() => {
      if (this.db.prepare('SELECT revision FROM rules').get()) return;
      this.db.prepare('INSERT INTO rules_history VALUES (1,?)').run(JSON.stringify(initialRules));
      this.db.prepare('INSERT INTO rules VALUES (1,1)').run();
      const insert = this.db.prepare('INSERT INTO sku_catalog VALUES (?,?)');
      for (const item of SKU_MASTER.items) insert.run(item.sku, JSON.stringify(item));
    });
    // A failed rebuild rolls the migration back. The app still starts with the saved rules.
    try { this.write(() => {
      const { revision, rules } = this.currentRules();
      const facebook = migrateStatusRules(rules);
      const line = migrateLineStatuses(facebook ?? rules);
      const next = line ?? facebook;
      // Write only when a row changes, so other databases keep their revision.
      if (!next || isDeepStrictEqual(rules.statuses,next.statuses)) return;
      this.db.prepare('INSERT INTO rules_history VALUES (?,?)').run(revision+1,JSON.stringify(next));
      this.db.prepare('UPDATE rules SET revision=?').run(revision+1);
      // Rebuild covers live days only. Archive days before the cutoff stay locked.
      this.rebuild({ rulesChanged: true });
    }); } catch (error) { console.error('Status rule migration skipped:', error.message); }
    // ZORT orders saved as 'Other' before their channel was known (for example LINE before v0.3.24)
    // move to that channel, so a saved upload counts without a new import.
    try { this.write(() => { if (this.#reclassifyZortOrders()) this.rebuild(); }); }
    catch (error) { console.error('ZORT channel update skipped:', error.message); }
  }

  #reclassifyZortOrders() {
    const { rules } = this.currentRules();
    const aliases=new Map((rules.sourceChannels??[]).map(({alias,channel})=>[alias.toLowerCase(),channel]));
    const rows=this.db.prepare("SELECT id,order_id,metadata FROM source_orders WHERE source='zort' AND channel='Other'").all();
    const lines=this.db.prepare('SELECT position,payload FROM source_lines WHERE order_id=? ORDER BY position');
    const taken=this.db.prepare("SELECT 1 FROM source_orders WHERE source='zort' AND channel=? AND order_id=?");
    const moveOrder=this.db.prepare('UPDATE source_orders SET channel=?,metadata=? WHERE id=?');
    const moveLine=this.db.prepare('UPDATE source_lines SET payload=? WHERE order_id=? AND position=?');
    let moved=0;
    for (const row of rows) {
      const saved=lines.all(row.id).map(line=>({position:line.position,line:JSON.parse(line.payload)}));
      const source=saved[0]?.line.sourceChannel;
      if (typeof source!=='string'||!source) continue;
      const channel=channelFor(aliases.get(source.toLowerCase())??source);
      // A later import of the same order under the new channel already holds it.
      if (!ZORT_CHANNELS.includes(channel)||taken.get(channel,row.order_id)) continue;
      const order=JSON.parse(row.metadata);
      moveOrder.run(channel,JSON.stringify({...order,channel,...(order.key?{key:'zort|'+channel+'|'+row.order_id}:{})}),row.id);
      for (const {position,line} of saved) moveLine.run(JSON.stringify({...line,channel}),row.id,position);
      moved++;
    }
    return moved;
  }

  write(work) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  currentRules() {
    const row = this.db.prepare('SELECT revision,payload FROM rules JOIN rules_history USING(revision)').get();
    return { revision: row.revision, rules: JSON.parse(row.payload) };
  }

  cutoff() {
    return this.db.prepare("SELECT cutoff FROM archive_state WHERE singleton=1").get()?.cutoff;
  }

  facts(from, to, origin = null) {
    return this.db.prepare(`SELECT day AS date,channel,kind,fact_key AS key,payload
      FROM report_facts WHERE day BETWEEN ? AND ? AND (? IS NULL OR origin=?)
      ORDER BY origin,day,ordinal`).all(from,to,origin,origin)
      .map(row => ({ ...row, payload: JSON.parse(row.payload) }));
  }

  // Archive days stay locked, with one exception: EVE AND BOY rows may fill an archive day
  // that has no archive EVE AND BOY facts. Those rows add the partner channel and change no other channel.
  archiveLocked(orders) {
    const cutoff=this.cutoff();
    if (!cutoff) return false;
    const eveDay=this.db.prepare("SELECT 1 FROM report_facts WHERE origin='archive' AND channel=? AND day=? LIMIT 1");
    return orders.some(order=>order.date<=cutoff&&(order.source!=='eve'||!!eveDay.get(EVE_CHANNEL,order.date)));
  }

  eveOverlap(from,to) {
    return !!this.db.prepare(`SELECT 1 FROM source_orders WHERE source='eve'
      AND json_extract(metadata,'$.reportFrom')<=? AND json_extract(metadata,'$.reportTo')>=? LIMIT 1`).get(to,from);
  }

  catalogLookup() {
    const query=this.db.prepare('SELECT payload FROM sku_catalog WHERE sku=?');
    return sku=>JSON.parse(query.get(sku)?.payload??'null');
  }

  parseUpload(bytes, filename, rules) {
    // Existing EVE rows carry the confirmed barcode-to-SKU links in the private database.
    const codes=this.db.prepare(`SELECT json_extract(o.metadata,'$.productCode') AS code,
      MIN(json_extract(l.payload,'$.sku')) AS sku
      FROM source_orders o JOIN source_lines l ON l.order_id=o.id AND l.position=0
      WHERE o.source='eve' GROUP BY code HAVING COUNT(DISTINCT json_extract(l.payload,'$.sku'))=1`).all();
    return parseSalesFile(bytes,filename,rules.fieldAliases,rules.sourceChannels,
      this.catalogLookup(),new Map([...Object.entries(EVE_BARCODES),...codes.map(({code,sku})=>[code,sku])]));
  }

  importFile(bytes, filename, expected = {}) {
    return this.write(() => {
      const result = this.#stageFile(bytes,filename,expected);
      return result.duplicate ? result : { ...result, changedDays: this.rebuild() };
    });
  }

  #stageFile(bytes, filename, expected) {
    const hash = sha256(bytes);
    if (expected.hash && expected.hash !== hash) throw new Error('Original SHA-256 mismatch');
    if (this.db.prepare('SELECT id FROM import_batches WHERE sha256=?').get(hash)) return { duplicate: true };
    const {revision,rules}=this.currentRules();
    const parsed = this.parseUpload(bytes,filename,rules);
    if (parsed.errorCount || !parsed.orderCount) throw new Error(`Import rejected: ${parsed.errorCount} invalid rows or orders`);
    if (expected.source && (expected.source !== parsed.source || expected.orders !== parsed.orderCount)) {
      throw new Error('Original source or order count does not match capture');
    }
    return this.#stageOrders(hash,filename,parsed.source,parsed.orders,revision);
  }

  publishUpload({hash,filename,source,orders,fieldRevision}, complete) {
    return this.write(() => {
      let batch=this.db.prepare('SELECT id FROM import_batches WHERE sha256=?').get(hash)?.id;
      if (!batch) {
        batch=this.#stageOrders(hash,filename,source,orders,fieldRevision).batch;
        this.rebuild();
      }
      complete(batch);
    });
  }

  #stageOrders(hash,filename,source,orders,fieldRevision) {
    if(source==='eve'){
      const [{reportFrom,reportTo}]=orders;
      if(this.eveOverlap(reportFrom,reportTo)) throw new EveOverlapError();
    }
    const batch = this.db.prepare('INSERT INTO import_batches(sha256,source,filename) VALUES (?,?,?) RETURNING id')
      .get(hash,source,filename).id;
    if (fieldRevision!==undefined) this.db.prepare('INSERT INTO import_field_revisions VALUES (?,?)').run(batch,fieldRevision);
    const observe=this.db.prepare('INSERT OR IGNORE INTO order_status_observations VALUES (?,?,?,?)');
    const prior=this.db.prepare(`SELECT o.id,o.batch,o.day,json_extract(l.payload,'$.status') AS status
      FROM source_orders o JOIN source_lines l ON l.order_id=o.id AND l.position=0
      WHERE o.source=? AND o.channel=? AND o.order_id=?`);
    const upsert = this.db.prepare(`INSERT INTO source_orders(source,channel,order_id,day,batch,metadata)
      VALUES (?,?,?,?,?,?) ON CONFLICT(source,channel,order_id)
      DO UPDATE SET day=excluded.day,batch=excluded.batch,metadata=excluded.metadata RETURNING id`);
    const clear = this.db.prepare('DELETE FROM source_lines WHERE order_id=?');
    const insert = this.db.prepare('INSERT INTO source_lines VALUES (?,?,?)');
    for (const { lines, ...order } of orders) {
      const previous=prior.get(order.source,order.channel,order.orderId);
      if (previous?.status) observe.run(previous.id,previous.batch,previous.status,previous.day);
      const { id } = upsert.get(order.source,order.channel,order.orderId,order.date,batch,JSON.stringify(order));
      if (lines[0]?.status) observe.run(id,batch,lines[0].status,order.date);
      clear.run(id);
      lines.forEach((line,i) => insert.run(id,i,JSON.stringify(line)));
    }
    return { orders: orders.length, batch };
  }

  loadArchive(bytes, filename, expected) {
    return this.write(() => {
      const result = this.#stageArchive(bytes,filename,expected);
      if (!result.duplicate) this.rebuild({refreshDays:this.#archiveDays()});
      return result;
    });
  }

  #archiveDays() {
    return this.db.prepare("SELECT DISTINCT day FROM report_facts WHERE origin='archive'").all().map(row=>row.day);
  }

  #stageArchive(bytes, filename, { hash, cutoff, revision, summary }) {
    const digest = sha256(bytes);
    if (hash && digest !== hash) throw new Error('Archive SHA-256 mismatch');
    if (this.db.prepare('SELECT id FROM import_batches WHERE sha256=?').get(digest)) return { duplicate: true };
    if (this.cutoff()) throw new Error('Archive already exists');
    const archive = validateHistory(JSON.parse(new TextDecoder('utf-8',{ fatal:true }).decode(bytes)));
    if (archive.metadata.to !== cutoff || !revision ||
        (summary && JSON.stringify(archive.metadata.summary) !== JSON.stringify(summary))) {
      throw new Error('Archive metadata differs from capture');
    }
    this.db.prepare("INSERT INTO import_batches(sha256,source,filename) VALUES (?,'archive',?)").run(digest,filename);
    this.db.prepare('INSERT INTO archive_state VALUES (1,?,?)').run(cutoff,revision);
    for (const [day,rows] of groups(archive.rows,row=>row.date)) {
      this.replaceFacts('archive',day,rows,revision);
    }
    return { facts: archive.rows.length };
  }

  bootstrap(archive, files) {
    return this.write(() => {
      const result = this.#stageArchive(archive.bytes,archive.filename,archive.expected);
      for (const file of files) this.#stageFile(file.bytes,file.filename,file.expected);
      const refreshDays = result.duplicate ? [] : this.#archiveDays();
      return this.rebuild({refreshDays});
    });
  }

  importSkuCatalog(singlesBytes,bundleBytes,{expectedRevision}={}) {
    const rows=readZortCatalog(singlesBytes,bundleBytes,this.catalogLookup());
    const source={singles:sha256(singlesBytes),bundles:sha256(bundleBytes)};
    return this.write(()=>{
      const {revision,rules}=this.currentRules();
      if(expectedRevision!==undefined&&expectedRevision!==revision) {
        throw Object.assign(new Error('มีการเปลี่ยนการตั้งค่า กรุณาโหลดข้อมูลล่าสุดแล้วลองอีกครั้ง'),{status:409});
      }
      const entries=[...rows.singles,...rows.bundles];
      const existing=this.db.prepare('SELECT payload FROM sku_catalog WHERE sku=?');
      // Each ZORT export has a new time stamp, so compare the content and not the file hash.
      if (rules.skuCatalogSource&&entries.every(row=>
          isDeepStrictEqual(row,JSON.parse(existing.get(row.sku)?.payload??'null')))) return {...rows,duplicate:true,revision};
      const upsert=this.db.prepare('INSERT INTO sku_catalog VALUES (?,?) ON CONFLICT(sku) DO UPDATE SET payload=excluded.payload');
      for(const row of entries) upsert.run(row.sku,JSON.stringify(row));
      const next={...rules,skuCatalogSource:source};
      this.db.prepare('INSERT INTO rules_history VALUES (?,?)').run(revision+1,JSON.stringify(next));
      this.db.prepare('UPDATE rules SET revision=?').run(revision+1);
      this.rebuild({rulesChanged:true});
      return {...rows,duplicate:false,revision:revision+1};
    });
  }

  changeRules(rules,{expectedRevision}={}) {
    const next = validateRules(rules);
    return this.write(() => {
      const { revision, rules: prior } = this.currentRules();
      if (expectedRevision!==undefined&&expectedRevision!==revision) {
        throw Object.assign(new Error('มีการเปลี่ยนการตั้งค่า กรุณาโหลดข้อมูลล่าสุดแล้วลองอีกครั้ง'),{status:409});
      }
      const cutoff=this.cutoff();
      const previousLinks=validateSalesReversals(prior);
      const linked = link=>link.orderDate<=cutoff||link.creditNoteDate<=cutoff;
      if (cutoff && !isDeepStrictEqual(previousLinks.filter(linked),next.filter(linked))) {
        throw new Error('Reversal changes cannot affect Archive dates');
      }
      this.db.prepare('INSERT INTO rules_history VALUES (?,?)').run(revision+1,JSON.stringify(rules));
      this.db.prepare('UPDATE rules SET revision=?').run(revision+1);
      // Field aliases affect only new imports. Existing normalized records stay fixed.
      if (isDeepStrictEqual(prior.mappings,rules.mappings)&&isDeepStrictEqual(prior.statuses,rules.statuses)&&
          isDeepStrictEqual(prior.salesReversals,rules.salesReversals)&&prior.zortSalesBasis===rules.zortSalesBasis&&prior.marketplaceZeroValueTypes===rules.marketplaceZeroValueTypes) return [];
      return this.rebuild({ rulesChanged: true });
    });
  }

  replaceFacts(origin, day, rows, revision) {
    this.db.prepare('DELETE FROM report_facts WHERE origin=? AND day=?').run(origin,day);
    const insert = this.db.prepare('INSERT INTO report_facts VALUES (?,?,?,?,?,?,?,?)');
    rows.forEach((row,index)=>insert.run(origin,day,row.channel,index,revision,row.kind,row.key,JSON.stringify(row.payload)));
  }

  rebuild({ refreshDays = [], rulesChanged = false } = {}) {
    const { revision, rules } = this.currentRules();
    const orders = this.db.prepare(`SELECT id,metadata FROM source_orders WHERE day>? OR (source='eve' AND day NOT IN
      (SELECT day FROM report_facts WHERE origin='archive' AND channel=?)) ORDER BY id`).all(this.cutoff() ?? '',EVE_CHANNEL);
    const lines = this.db.prepare('SELECT payload FROM source_lines WHERE order_id=? ORDER BY position');
    for (const row of orders) {
      row.order = { ...JSON.parse(row.metadata), lines: lines.all(row.id).map(line=>JSON.parse(line.payload)) };
    }
    // Linked documents and the engine's SKU names can affect dates outside the import.
    // Calculate against all winning live orders, then write only changed day groups.
    const live = orders.map(row=>row.order);
    let calculated;
    try {
      // A database without an imported catalog replays the captured catalog.
      const catalog=new Map(this.db.prepare('SELECT sku,payload FROM sku_catalog').all()
        .map(row=>[row.sku,JSON.parse(row.payload)]));
      const findItem=catalog?(sku=>catalog.get(sku)??null):undefined;
      calculated = calculate(applyShippingBasis(live.filter(order=>order.source!=='eve'),rules),liveStatusRules(rules),findItem);
      calculated.rows.push(...eveFacts(live.filter(order=>order.source==='eve')));
    } catch (error) {
      throw explainReversalError(live,rules,error);
    }
    const next = groups(calculated.rows,row=>row.date);
    const previous = groups(this.facts('0000-01-01','9999-12-31','live'),row=>row.date);
    const affected = new Set(refreshDays);
    for (const day of new Set([...next.keys(),...previous.keys()])) {
      const rows = next.get(day) ?? [];
      if (!rulesChanged && isDeepStrictEqual(rows,previous.get(day) ?? [])) continue;
      this.replaceFacts('live',day,rows,revision);
      affected.add(day);
    }
    for (const day of affected) this.replaceRollups(day,this.facts(day,day));
    return [...affected].sort();
  }

  replaceRollups(day, rows) {
    this.db.prepare('DELETE FROM sales_day_channel WHERE day=?').run(day);
    this.db.prepare('DELETE FROM sales_day_channel_sku WHERE day=?').run(day);
    this.db.prepare('DELETE FROM order_value_day WHERE day=?').run(day);
    const insertDay = this.db.prepare('INSERT INTO sales_day_channel VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const insertSku = this.db.prepare('INSERT INTO sales_day_channel_sku VALUES (?,?,?,?,?,?,?)');
    const insertValue = this.db.prepare('INSERT INTO order_value_day VALUES (?,?,?,?)');
    for (const [channel,group] of groups(rows,row=>row.channel)) {
      const report = aggregate(group);
      const summary = report.summary;
      for(const row of group.filter(row=>row.kind==='estimate')){
        report.qa.orderSalesDifferenceCents+=row.payload.salesCents;
        report.qa.orderUnitsDifference+=row.payload.units;
        report.qa.basketSalesDifferenceCents+=row.payload.salesCents;
      }
      if (Object.values(report.qa).some(value=>value!==0)) throw new Error(`Rebuild QA failed for ${day} / ${channel}`);
      const commercial = report.orders.filter(order=>order.salesEligible);
      const missing = new Set(group.filter(row=>row.kind==='stock' &&
        row.payload.source==='MARKETPLACE_RAW' && row.payload.expected>0 && !row.payload.exists).map(row=>row.payload.orderId));
      insertDay.run(day,channel,summary.salesCents,summary.orders,summary.units,summary.reportedOrders,
        summary.grossOrders,summary.cancelled,commercial.length,summary.issues,
        report.issues.filter(issue=>issue.code==='PENDING_RETURN_REVIEW').length,
        report.issues.filter(issue=>issue.code==='SKU_MASTER_MISSING').length,missing.size,
        JSON.stringify(report.baskets.map(({orders,salesCents})=>[orders,salesCents])),JSON.stringify(report.qa));
      for (const item of report.products) insertSku.run(day,channel,item.sku,item.product,item.salesCents,item.units,item.orders);
      for (const [value,members] of groups(commercial,order=>order.salesCents)) insertValue.run(day,channel,value,members.length);
    }
  }
}
