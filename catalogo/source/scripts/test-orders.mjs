import assert from 'node:assert/strict';
import {catalogOrders} from '../worker/catalog-orders.js';
import {randomUUID} from 'node:crypto';

const records = new Map();
const bucket = {
  async get(key) {const row = records.get(key);return row && {etag: row.etag, json: async () => JSON.parse(row.value)};},
  async put(key, value, {httpMetadata, onlyIf}) {
    const row = records.get(key);
    if (onlyIf.etagDoesNotMatch && row || onlyIf.etagMatches && onlyIf.etagMatches !== row?.etag) return null;
    records.set(key, {value, type: httpMetadata.contentType, etag: randomUUID()});
    return {};
  }
};
const item = {id: randomUUID(), brand: 'K&M', model: 'Produto', size: 'Único', price: 150};
records.set('catalog.json', {value: JSON.stringify({products: [item]})});
const env = {DB: {prepare: () => ({bind: (...args) => ({all: async () => ({
  results: [...records].filter(([,row]) => args.includes(row.type)).map(([key]) => ({key}))
})})})}};
const reply = (_, data, status = 200) => Response.json(data, {status});
const verify = async req => req.headers.get('authorization') === 'Bearer admin';
const call = (method, body, action, auth = false) => catalogOrders(
  new Request('https://example.com/api/orders' + (action ? '?action=' + action : ''), {
    method, headers: {origin: 'https://kmimportsz.github.io', ...(auth ? {authorization: 'Bearer admin'} : {})},
    ...(body ? {body: JSON.stringify(body)} : {})
  }), env, bucket, reply, verify, async () => null
);
const order = {id: randomUUID(), name: 'Ana Silva', phone: '5511999999999', mode: 'pickup', note: '',
  items: [{id: item.id, unitCents: 15000, quantity: 2}]};
assert.equal((await call('POST',{...order,items:[{...order.items[0],unitCents:100}]})).status,409);
const created = await (await call('POST',order)).json();
assert.equal(created.status,'pending');
assert.deepEqual(await (await call('POST',order)).json(),created);
assert.equal((await call('GET')).status,401);
const listed = (await (await call('GET',null,null,true)).json()).orders;
assert.equal(listed.length,1);
assert.equal(listed[0].totalCents,30000);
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
