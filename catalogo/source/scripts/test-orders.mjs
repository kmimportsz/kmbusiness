import assert from 'node:assert/strict';
import {catalogOrders} from '../worker/catalog-orders.js';
import {randomUUID} from 'node:crypto';

import {DatabaseSync} from 'node:sqlite';
const sql = new DatabaseSync(':memory:');
sql.exec('CREATE TABLE objects (key TEXT PRIMARY KEY, etag TEXT NOT NULL, content_type TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL)');
const db = {
  prepare(statement) {
    return {bind: (...args) => ({
      all: async () => ({results: sql.prepare(statement).all(...args)}),
      run: () => sql.prepare(statement).run(...args)
    })};
  },
  async batch(commands) {
    sql.exec('BEGIN');
    try {for (const command of commands) command.run();sql.exec('COMMIT');}
    catch (error) {sql.exec('ROLLBACK');throw error;}
  }
};
const bucket = {
  async get(key) {
    const row = sql.prepare('SELECT etag, CAST(data AS TEXT) AS value FROM objects WHERE key=?').get(key);
    return row && {etag: row.etag, json: async () => JSON.parse(row.value)};
  },
  async put(key, value, {httpMetadata, onlyIf}) {
    const etag = randomUUID();
    const bytes = Buffer.from(value);
    const result = onlyIf.etagDoesNotMatch
      ? sql.prepare('INSERT OR IGNORE INTO objects VALUES (?,?,?,?,?)').run(key, etag, httpMetadata.contentType, bytes.length, bytes)
      : sql.prepare('UPDATE objects SET etag=?,content_type=?,size=?,data=? WHERE key=? AND etag=?')
        .run(etag, httpMetadata.contentType, bytes.length, bytes, key, onlyIf.etagMatches);
    return result.changes ? {etag} : null;
  }
};
const item = {id: randomUUID(), brand: 'K&M', model: 'Produto', size: 'Único', price: 150, photo: '/images/' + randomUUID()};
await bucket.put('catalog.json', JSON.stringify({products: [item]}), {httpMetadata:{contentType:'application/json'}, onlyIf:{etagDoesNotMatch:'*'}});
const env = {DB: db};
const reply = (_, data, status = 200) => Response.json(data, {status});
const verify = async req => req.headers.get('authorization') === 'Bearer admin';
const call = (method, body, action, auth = false) => catalogOrders(
  new Request('https://example.com/api/orders' + (action ? '?action=' + action : ''), {
    method, headers: {origin: 'https://kmimportsz.github.io', ...(auth ? {authorization: 'Bearer admin'} : {})},
    ...(body ? {body: JSON.stringify(body)} : {})
  }), env, bucket, reply, verify, async () => 1501
);
const order = {id: randomUUID(), name: 'Ana Silva', phone: '5511999999999', mode: 'pickup', note: '',
  items: [{id: item.id, unitCents: 15000, quantity: 1}]};
assert.equal((await call('POST',{...order,items:[{...order.items[0],unitCents:100}]})).status,409);
const created = await (await call('POST',order)).json();
assert.equal(created.status,'pending');
assert.deepEqual(await (await call('POST',order)).json(),created);
assert.equal((await call('GET')).status,401);
const listed = (await (await call('GET',null,null,true)).json()).orders;
assert.equal(listed.length,1);
assert.equal(listed[0].totalCents,15000);
const edited = {id:order.id,revision:1,name:'Ana Nova',phone:order.phone,note:'Retirada às 16h',totalCents:28000,costCents:11000};
assert.equal((await call('PUT',edited,'edit')).status,401);
assert.equal((await (await call('PUT',edited,'edit',true)).json()).order.name,'Ana Nova');
assert.equal((await call('PUT',edited,'reject',true)).status,409);
const claimed = await (await call('PUT',{...edited,revision:2},'approve',true)).json();
assert.equal(claimed.order.status,'approving');
assert.equal(claimed.order.totalCents,28000);
assert.equal((await call('PUT',{id:order.id,revision:3},'reject',true)).status,409);
assert.equal((await (await call('PUT',{id:order.id},'finish',true)).json()).order.status,'accepted');
assert.equal((await (await call('POST',order)).json()).status,'accepted');
const second = {...order,id:randomUUID()};
await call('POST',second);
assert.equal((await (await call('PUT',{id:second.id,revision:1},'reject',true)).json()).order.status,'rejected');
assert.equal((await (await call('GET',null,null,true)).json()).orders.length,0);
console.log('Orders: prices, permissions, edits, idempotency, approval, refusal and queue visibility verified.');

const split = {...order,id:randomUUID(),mode:'delivery', address:{cep:'05111111',street:'Rua Teste',number:'2',reference:''},
  items:[{...order.items[0],quantity:2}]};
const responses = await Promise.all([call('POST',split),call('POST',split)]);
const receipts = await Promise.all(responses.map(response => response.json()));
assert.deepEqual(receipts[0],receipts[1]);
assert.equal(new Set(receipts[0].codes).size,2);
const children = (await (await call('GET',null,null,true)).json()).orders;
assert.equal(children.length,2);
assert.ok(children.every(child => child.items[0].quantity === 1 && child.items[0].photo === item.photo));
assert.equal(children.reduce((sum,child) => sum + child.totalCents,0),31501);
console.log('Orders: atomic split, photo, distinct numbers, duplicate submissions and exact freight verified.');
