/* Orders from the storefront become normal sales only after approval. */
const catalogOrdersUrl = 'https://km-camisetas-oficial.km-prospect-ai-app.workers.dev/api/orders';
let pendingCatalogOrders = [];
let ordersLoading = false;
let ordersError = '';

async function catalogOrderApi(action, data) {
  const user = au?.currentUser;
  if (!user) throw Error('Entre na sua conta para acessar os pedidos.');
  const headers = new Headers({Authorization: 'Bearer ' + await user.getIdToken()});
  if (data) headers.set('Content-Type', 'application/json');
  const response = await fetch(action ? catalogOrdersUrl + '?action=' + action : catalogOrdersUrl, {
    method: data ? 'PUT' : 'GET', headers, ...(data ? {body: JSON.stringify(data)} : {})
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Não foi possível acessar o pedido.');
  return result;
}

function catalogOrderPhoto(item) {
  return /^\/images\/[a-f0-9-]{36}$/i.test(item?.photo || '')
    ? new URL(item.photo, catalogOrdersUrl).href : '';
}

function catalogOrderPage() {
  const cards = pendingCatalogOrders.map(order =>
    `<div class="card item"><b>${esc(order.code)} · ${esc(order.name)}</b>
    <div class="sub">${money(order.totalCents / 100)} · ${order.status === 'approving' ? 'Aceite em andamento' : 'Aguardando decisão'}</div>
    <button type="button" data-catalog-order="${esc(order.id)}">Revisar pedido</button></div>`).join('');
  return `<div class="section-top"><h1>Pedidos do catálogo</h1><button type="button" class="g" onclick="refreshCatalogOrders()">Atualizar</button></div>
    <p class="sub" role="status">${esc(ordersError || (ordersLoading ? 'Carregando pedidos…' : cards ? '' : 'Nenhum pedido pendente.'))}</p>${cards}`;
}

async function refreshCatalogOrders() {
  if (ordersLoading) return;
  ordersLoading = true;
  pendingCatalogOrders = [];
  ordersError = '';
  if (tab === 'orders') render();
  const user = au?.currentUser;
  try {
    const {orders} = await catalogOrderApi();
    if (user === au?.currentUser) pendingCatalogOrders = orders.sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    if (user === au?.currentUser) ordersError = error.message;
  } finally {
    ordersLoading = false;
    if (tab === 'orders') render();
  }
}

function openCatalogOrder(order) {
  const approving = order.status === 'approving';
  const address = order.address;
  const lines = order.items.map(item => {
    const photo = catalogOrderPhoto(item);
    return `<li class="row" style="margin:8px 0">${photo ? `<img src="${photo}" alt="Foto de ${esc(item.model)}" style="width:80px;height:80px;object-fit:cover;border-radius:8px">` : ''}
      <span>${esc(`${item.quantity} × ${item.brand} — ${item.model} · ${item.size}`)}</span></li>`;
  });
  modal(`<h1>Revisar pedido ${esc(order.code)}</h1>
    <ul>${lines.join('')}</ul>
    <p>${address ? esc(`${address.street}, ${address.number} · CEP ${address.cep} · ${address.reference}`) : 'Retirada'}</p>
    ${order.shippingCents === null ? '<p class="warn">Frete pendente. Inclua o valor combinado no total antes de aceitar.</p>' : ''}
    <form id="catalogOrderForm">
      <label>Nome <input name="name" required maxlength="120" value="${esc(order.name)}"></label>
      <label>Telefone <input name="phone" required inputmode="tel" value="${esc(order.phone)}"></label>
      <label>Valor total (R$) <input name="total" required type="number" min="0.01" max="10000000" step="0.01" value="${order.totalCents / 100}"></label>
      <label>Custo (R$) <input name="cost" required type="number" min="0" max="10000000" step="0.01" value="${(order.costCents || 0) / 100}"></label>
      <label>Observações <textarea name="note" maxlength="1500">${esc(order.note)}</textarea></label>
      <p id="catalogOrderFeedback" role="status"></p>
      <div class="row">
      ${approving ? '<button type="submit">Concluir aceite</button>' : '<button type="button" class="g" data-decision="edit">Salvar alterações</button><button type="submit">Aceitar</button><button type="button" class="g" data-decision="reject">Recusar</button>'}
      </div>
    </form>`);
  const form = $('catalogOrderForm');
  if (approving) Array.from(form.elements).filter(el => el.name).forEach(el => {el.disabled = true;});
  let busy = false;
  const decide = async action => {
    if (order.status === 'approving' && action !== 'approve') return;
    if (busy || (action !== 'reject' && !form.reportValidity())) return;
    if (action === 'reject' && !confirm('Recusar este pedido?')) return;
    busy = true;
    const buttons = Array.from(form.querySelectorAll('button'));
    buttons.forEach(button => {button.disabled = true;});
    $('catalogOrderFeedback').textContent = '';
    try {
      if (action === 'approve' && (!au?.currentUser || !db)) {
        throw Error('Entre novamente no Business para registrar a venda.');
      }
      const fields = form.elements;
      const digits = fields.phone.value.replace(/\D/g,'');
      const payload = {id: order.id, revision: order.revision, name: fields.name.value.trim(),
        phone: [10,11].includes(digits.length) ? '55' + digits : digits,
        totalCents: Math.round(Number(fields.total.value) * 100), costCents: Math.round(Number(fields.cost.value) * 100),
        note: fields.note.value.trim().replace(/[\x00-\x1f\x7f]/g,' ')};
      if (order.status !== 'approving') order = (await catalogOrderApi(action, payload)).order;
      if (action === 'approve') {
        await registerCatalogSale(order);
        await catalogOrderApi('finish', {id: order.id});
        closeM();
        go('sales');
      } else {
        closeM();
        await refreshCatalogOrders();
      }
    } catch (error) {
      if (!$('catalogOrderFeedback')) return;
      if (order.status === 'approving' && !approving) openCatalogOrder(order);
      $('catalogOrderFeedback').textContent = error.message || 'Não foi possível concluir. Tente novamente.';
    } finally {
      busy = false;
      buttons.forEach(button => {button.disabled = false;});
    }
  };
  form.onsubmit = event => {event.preventDefault();void decide('approve');};
  form.querySelectorAll('[data-decision]').forEach(button => {
    button.onclick = () => {void decide(button.dataset.decision);};
  });
}

async function registerCatalogSale(order) {
  const id = 'catalog-' + order.id;
  const ref = db.collection('sales').doc(id);
  const date = today();
  const price = order.totalCents / 100;
  const name = order.items.map(item => `${item.quantity} × ${item.brand} ${item.model} (${item.size})`).join(' · ');
  const address = order.address;
  const fulfillment = address ? `Entrega: ${address.street}, ${address.number}, CEP ${address.cep}. ${address.reference}` : 'Retirada';
  const at = new Date().toISOString();
  const sale = {id, pid: '', name, img: catalogOrderPhoto(order.items[0]), cost: (order.costCents || 0) / 100, price, client: order.name, phone: order.phone,
    note: [order.code, fulfillment, order.note].filter(Boolean).join(' · '),
    date, inst: [{v: price, d: date, paid: false}], createdAt: at, source: 'catalog',
    events: [{id, label: 'Pedido do catálogo aceito', actor: au.currentUser.email || 'Business', at}]};
  const user = au.currentUser;
  const persisted = await db.runTransaction(async transaction => {
    const current = await transaction.get(ref);
    if (current.exists) return {...current.data(), id};
    transaction.set(ref, sale);
    return sale;
  });
  if (au.currentUser !== user) return;
  const index = S.sales.findIndex(item => item.id === id);
  if (index === -1) S.sales.push(persisted);
  else S.sales[index] = persisted;
  last.sales[id] = JSON.stringify(persisted);
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-catalog-order]');
  if (!button) return;
  const order = pendingCatalogOrders.find(item => item.id === button.dataset.catalogOrder);
  if (order) openCatalogOrder(order);
});
