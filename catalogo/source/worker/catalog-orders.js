const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/;
const prefix = 'customer-orders/';
const type = status => 'application/vnd.km.order.' + status + '+json';
const clean = (value, max) => typeof value === 'string' && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
const cents = value => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000;

export async function catalogOrders(request, env, bucket, reply, verify, quoteShipping) {
  const query = new URL(request.url).searchParams;
  const fail = (message, status = 400) => reply(request, {error: message}, status);
  if (request.method === 'GET') {
    if (!await verify(request, env)) return fail('Acesso restrito.', 401);
    const {results} = await env.DB.prepare(
      'SELECT key FROM objects WHERE key>=? AND key<? AND content_type IN (?,?) ORDER BY key LIMIT 100'
    ).bind(prefix, 'customer-orders0', type('pending'), type('approving')).all();
    const orders = await Promise.all(results.map(async row => (await bucket.get(row.key))?.json()));
    return reply(request, {orders: orders.filter(order => ['pending','approving'].includes(order?.status))});
  }
  if (!['POST','PUT'].includes(request.method)) return fail('Método inválido.', 405);
  if (!request.headers.get('origin')) return fail('Origem inválida.', 403);
  if (request.method === 'PUT' && !await verify(request, env)) return fail('Acesso restrito.', 401);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 24000) return fail('Pedido muito grande.', 413);
    body = JSON.parse(raw);
  } catch {
    return fail('Dados inválidos.');
  }
  if (typeof body?.id !== 'string' || !uuid.test(body.id)) return fail('Pedido inválido.');
  const key = prefix + body.id;
  const existing = await bucket.get(key);
  const save = (order, condition) => bucket.put(key, JSON.stringify(order), {
    httpMetadata: {contentType: type(order.status)}, onlyIf: condition
  });
  if (request.method === 'PUT') {
    if (!existing) return fail('Pedido não encontrado.', 404);
    const order = await existing.json();
    const action = query.get('action');
    if (action === 'finish' && order.status === 'accepted') return reply(request, {order});
    if (action === 'finish' && order.status === 'approving') order.status = 'accepted';
    else if (order.status !== 'pending' || body.revision !== order.revision) {
      return fail('O pedido mudou. Atualize a lista e tente novamente.', 409);
    } else if (action === 'reject') {
      order.status = 'rejected';
    } else if (action === 'edit' || action === 'approve') {
      if (!clean(body.name, 120) || !body.name.trim() || !/^55[1-9]\d{9,10}$/.test(body.phone) ||
          !clean(body.note, 1500) || !cents(body.costCents) || !cents(body.totalCents) || body.totalCents === 0) return fail('Confira cliente, telefone e valor.');
      Object.assign(order, {name: body.name.trim(), phone: body.phone, note: body.note, totalCents: body.totalCents, costCents: body.costCents});
      if (action === 'approve') order.status = 'approving';
    } else return fail('Ação inválida.');
    order.revision++;
    const stored = ['accepted','rejected'].includes(order.status)
      ? {id: order.id, code: order.code, status: order.status, revision: order.revision} : order;
    const updated = await save(stored, {etagMatches: existing.etag});
    return updated ? reply(request, {order: stored}) : fail('O pedido mudou. Atualize a lista.', 409);
  }

  const receipt = order => reply(request, {code: order.code, status: order.status});
  if (existing) return receipt(await existing.json());
  if (!clean(body.name,120) || body.name.trim().split(/\s+/).length < 2 ||
      !/^55[1-9]\d{9,10}$/.test(body.phone) || !clean(body.note,500) ||
      !['pickup','delivery'].includes(body.mode) || !Array.isArray(body.items) ||
      !body.items.length || body.items.length > 200) return fail('Confira os dados do pedido.');
  const catalog = await bucket.get('catalog.json');
  if (!catalog) return fail('Catálogo indisponível.', 503);
  const {products} = await catalog.json();
  const byId = new Map(products.map(product => [product.id, product]));
  const ids = new Set();
  const items = [];
  for (const line of body.items) {
    const product = byId.get(line?.id);
    if (!product || product.available === false || ids.has(line.id) ||
        !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99 ||
        Math.round(product.price * 100) !== line.unitCents) {
      return fail('Um produto ou preço mudou. Confira a sacola novamente.', 409);
    }
    ids.add(line.id);
    items.push({id: line.id, brand: product.brand, model: product.model,
      size: product.size, quantity: line.quantity, unitCents: line.unitCents});
  }
  let address = null;
  let shippingCents = 0;
  if (body.mode === 'delivery') {
    const input = body.address;
    if (!input || !/^\d{8}$/.test(input.cep) || !clean(input.street,160) || input.street.trim().length < 3 ||
        !/^\d{1,6}[a-z]?$/i.test(input.number) || !clean(input.reference,180)) return fail('Confira o endereço da entrega.');
    address = {cep: input.cep, street: input.street, number: input.number, reference: input.reference};
    shippingCents = await quoteShipping(address);
  }
  const subtotal = items.reduce((total, item) => total + item.quantity * item.unitCents, 0);
  const totalCents = subtotal + (shippingCents ?? 0);
  if (!cents(totalCents) || totalCents === 0) return fail('Valor fora do limite do pedido.');
  const order = {id: body.id, code: 'KM-' + body.id.slice(0,8).toUpperCase(), status: 'pending', revision: 1,
    createdAt: new Date().toISOString(), name: body.name.trim(), phone: body.phone, mode: body.mode,
    note: body.note, address, items, shippingCents, totalCents};
  if (await save(order, {etagDoesNotMatch: '*'})) return receipt(order);
  return receipt(await (await bucket.get(key)).json());
}
