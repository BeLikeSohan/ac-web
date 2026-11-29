// Mock backend for dashboard screenshots: maps an API request to a JSON response.
// The store, customers and products are made up. Shapes follow frontend/src/lib/types.ts.

const STORE_ID = 'st_demo';
const DAY = 86_400_000;
// Anchor 'now' to 6:30 pm today so timestamps read like a normal working day.
const NOW = new Date(new Date().setHours(18, 30, 0, 0)).getTime();
const ago = (ms) => new Date(NOW - ms).toISOString();

export const merchant = { id: 'm_demo', name: 'Marjan Haque', email: 'user2@washiul.com' };

export const store = {
  id: STORE_ID,
  name: 'Kapor Kotha',
  slug: 'kapor-kotha',
  currency: 'BDT',
  bot_persona: 'Friendly and polite. Reply in the language the customer uses (English, Bangla or Banglish). Keep answers short.',
  telegram_connected: true,
  telegram_bot_username: 'KaporKothaBot',
};

// Product images are served from a made-up host; capture.mjs intercepts it and returns
// imageSvg(): a soft colored tile with a simple garment shape.
export const IMAGE_HOST = 'https://cdn.kaporkotha.example';
const swatches = {};
const thumb = (bg, fg) => {
  const id = `img${Object.keys(swatches).length + 1}`;
  swatches[id] = [bg, fg];
  return `${IMAGE_HOST}/products/${id}.svg`;
};
export function imageSvg(url) {
  const id = url.match(/(img\d+)\.svg$/)?.[1];
  const [bg, fg] = swatches[id] ?? ['#eee', '#999'];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="${bg}"/>` +
    `<path d="M28 18l-12 8 5 12 7-3v27h24V35l7 3 5-12-12-8c-2 5-6 7-12 7s-10-2-12-7z" fill="${fg}"/></svg>`;
}

const P = (id, name, category, price, stock, sku, colors, sizes, img, extra = {}) => ({
  id,
  name,
  description: `${name}. Comfortable fabric, made in Bangladesh.`,
  category,
  price,
  sku,
  stock_quantity: stock,
  attributes: { colors, sizes },
  image_url: img,
  is_active: true,
  embedding_status: 'ready',
  ...extra,
});

export const products = [
  P('p01', 'Blue Cotton Panjabi', 'Panjabi', 1850, 24, 'PNJ-BLU-001', ['blue'], ['M', 'L', 'XL'], thumb('#dbe8fb', '#2a62c9')),
  P('p02', 'White Eid Panjabi (Embroidered)', 'Panjabi', 2650, 3, 'PNJ-WHT-002', ['white'], ['M', 'L'], thumb('#eef0f3', '#9aa3af')),
  P('p03', 'Maroon Silk Panjabi', 'Panjabi', 3200, 11, 'PNJ-MRN-003', ['maroon'], ['L', 'XL'], thumb('#f6dfe3', '#8c1d33')),
  P('p04', 'Jamdani Saree – Red & Gold', 'Saree', 6800, 6, 'SAR-JMD-010', ['red'], [], thumb('#fbe3d9', '#c2410c')),
  P('p05', 'Tangail Cotton Saree', 'Saree', 2400, 0, 'SAR-TNG-011', ['green', 'cream'], [], thumb('#e3f3e8', '#2f855a')),
  P('p06', 'Printed Lawn Three-Piece', 'Three-piece', 2950, 18, 'TPC-LWN-020', ['pink', 'mint'], ['S', 'M', 'L'], thumb('#fde7f1', '#be3a78')),
  P('p07', 'Georgette Kurti', 'Kurti', 1450, 2, 'KRT-GEO-030', ['black', 'navy'], ['S', 'M', 'L', 'XL'], thumb('#e4e6f0', '#2d3561')),
  P('p08', 'Handloom Cotton Kurti', 'Kurti', 1250, 32, 'KRT-HDL-031', ['mustard'], ['M', 'L'], thumb('#fbf0d4', '#b7791f')),
  P('p09', 'Kids Panjabi Set', 'Kids', 990, 15, 'KID-PNJ-040', ['sky blue'], ['4Y', '6Y', '8Y'], thumb('#dff3fb', '#1f8fbf')),
  P('p10', 'Men’s Formal Shirt', 'Shirt', 1350, 4, 'SHT-FRM-050', ['white', 'blue'], ['M', 'L', 'XL'], thumb('#e8eefb', '#3b5bdb')),
  P('p11', 'Nakshi Kantha Stole', 'Accessories', 1100, 9, 'ACC-NKS-060', ['multi'], [], thumb('#f3e8fb', '#7c3aed'), { embedding_status: 'pending' }),
  P('p12', 'Leather Kolhapuri Sandal', 'Footwear', 1650, 1, 'FTW-KLP-070', ['tan'], ['40', '41', '42'], null),
];

const categories = [...new Set(products.map((p) => p.category))].sort();

// ---------- orders ----------
const customers = [
  { id: 'c01', name: 'Rahim Uddin', phone: '01711-482913', address: 'House 12, Road 5, Dhanmondi, Dhaka' },
  { id: 'c02', name: 'Farzana Akter', phone: '01819-305577', address: 'Flat 4B, Shantinagar, Dhaka' },
  { id: 'c03', name: 'Tanvir Hasan', phone: '01552-761240', address: 'Agrabad C/A, Chattogram' },
  { id: 'c04', name: 'Sumaiya Islam', phone: '01913-228804', address: 'Zindabazar, Sylhet' },
  { id: 'c05', name: 'Arif Chowdhury', phone: '01674-559012', address: 'Sector 7, Uttara, Dhaka' },
  { id: 'c06', name: 'Nadia Rahman', phone: '01788-140366', address: 'Kazir Dewri, Chattogram' },
  { id: 'c07', name: 'Imran Hossain', phone: '01611-903427', address: 'Boalia, Rajshahi' },
  { id: 'c08', name: 'Mitu Begum', phone: '01922-675180', address: 'Mirpur 10, Dhaka' },
];

const ORDER_SPECS = [
  // [customerIdx, status, hoursAgo, [productId, qty, size, color][]]
  [0, 'confirmed', 0.6, [['p01', 1, 'L', 'blue']]],
  [1, 'confirmed', 2.2, [['p06', 1, 'M', 'pink'], ['p11', 1, null, 'multi']]],
  [2, 'shipped', 5, [['p03', 1, 'XL', 'maroon']]],
  [3, 'confirmed', 9, [['p04', 1, null, 'red']]],
  [4, 'shipped', 20, [['p09', 2, '6Y', 'sky blue']]],
  [5, 'delivered', 30, [['p08', 2, 'M', 'mustard']]],
  [6, 'cancelled', 44, [['p10', 1, 'L', 'white']]],
  [7, 'delivered', 52, [['p07', 1, 'M', 'black']]],
  [0, 'delivered', 75, [['p02', 1, 'L', 'white']]],
  [2, 'delivered', 98, [['p01', 2, 'XL', 'blue']]],
  [3, 'delivered', 120, [['p06', 1, 'L', 'mint']]],
  [5, 'delivered', 150, [['p12', 1, '41', 'tan']]],
];

const byId = Object.fromEntries(products.map((p) => [p.id, p]));
export const orders = ORDER_SPECS.map(([ci, status, h, lines], i) => {
  const c = customers[ci];
  const items = lines.map(([pid, quantity, size, color], j) => ({
    id: `oi${i}_${j}`,
    product_id: pid,
    product_name: byId[pid].name,
    unit_price: byId[pid].price,
    quantity,
    size,
    color,
  }));
  const created = ago(h * 3_600_000);
  return {
    id: `o${String(i + 1).padStart(2, '0')}`,
    order_number: 1048 - i,
    status,
    customer_id: c.id,
    customer_name: c.name,
    phone: c.phone,
    delivery_address: c.address,
    total_amount: items.reduce((s, it) => s + it.unit_price * it.quantity, 0),
    created_at: created,
    updated_at: created,
    items,
  };
});

// ---------- conversations ----------
const msg = (id, role, content, minsAgo, metadata = null) => ({ id, role, content, created_at: ago(minsAgo * 60_000), metadata });
const meta = (intent, retrieved, totalMs, extra = {}) => ({
  intent,
  retrieved,
  timings: { retrievalMs: Math.round(totalMs * 0.12), llmMs: Math.round(totalMs * 0.82), totalMs },
  state: 'browsing',
  order_number: null,
  ...extra,
});

const transcripts = {
  cv01: [
    msg('m1', 'customer', 'Assalamu alaikum. Blue panjabi ache?', 42),
    msg('m2', 'assistant', 'Walaikum assalam! Ji ache 😊\nBlue Cotton Panjabi — ৳1,850. Size M, L, XL available, stock e 24 ta ache.', 42, meta('product_question', [{ id: 'p01', name: 'Blue Cotton Panjabi', similarity: 0.86 }, { id: 'p03', name: 'Maroon Silk Panjabi', similarity: 0.61 }], 1380)),
    msg('m3', 'customer', 'L size ta order korte chai', 40),
    msg('m4', 'assistant', 'Sure! Blue Cotton Panjabi, size L, 1 ta. Apnar naam, phone number ar delivery address ta diben?', 40, meta('start_order', [{ id: 'p01', name: 'Blue Cotton Panjabi', similarity: null }], 1210, { state: 'collecting_order' })),
    msg('m5', 'customer', 'Rahim Uddin, 01711-482913, House 12, Road 5, Dhanmondi, Dhaka', 38),
    msg('m6', 'assistant', 'Dhonnobad! Order summary:\n• Blue Cotton Panjabi (L) × 1 — ৳1,850\nDelivery: House 12, Road 5, Dhanmondi, Dhaka\n\nConfirm korben? (yes / no)', 38, meta('provide_details', [{ id: 'p01', name: 'Blue Cotton Panjabi', similarity: null }], 1450, { state: 'confirming_order' })),
    msg('m7', 'customer', 'yes', 36),
    msg('m8', 'assistant', 'Order #1048 confirmed ✅ Amra 2–3 diner moddhe deliver korbo. Dhonnobad!', 36, meta('confirm_order', [], 640, { order_number: 1048 })),
  ],
  cv02: [
    msg('n1', 'customer', 'Do you have any three-piece for Eid?', 130),
    msg('n2', 'assistant', 'Yes! Printed Lawn Three-Piece — ৳2,950, in pink and mint, sizes S–L. 18 in stock.', 130, meta('product_question', [{ id: 'p06', name: 'Printed Lawn Three-Piece', similarity: 0.82 }], 1520)),
    msg('n3', 'customer', 'pink M please, and the kantha stole too', 128),
  ],
  cv03: [
    msg('k1', 'customer', 'জামদানি শাড়ির দাম কত?', 300),
    msg('k2', 'assistant', 'জামদানি শাড়ি – লাল ও সোনালি: ৳৬,৮০০। এখন স্টকে ৬টি আছে।', 300, meta('product_question', [{ id: 'p04', name: 'Jamdani Saree – Red & Gold', similarity: 0.88 }], 1690)),
  ],
};

export const conversations = [
  { id: 'cv01', channel: 'telegram', state: 'browsing', customer: { id: 'c01', display_name: 'Rahim Uddin', channel_user_id: '58213390' }, last_message: 'Order #1048 confirmed ✅ Amra 2–3 diner moddhe deliver korbo.', last_message_at: ago(36 * 60_000), message_count: 8 },
  { id: 'cv02', channel: 'telegram', state: 'collecting_order', customer: { id: 'c02', display_name: 'Farzana Akter', channel_user_id: '71920044' }, last_message: 'pink M please, and the kantha stole too', last_message_at: ago(128 * 60_000), message_count: 3 },
  { id: 'cv03', channel: 'telegram', state: 'browsing', customer: { id: 'c04', display_name: 'Sumaiya Islam', channel_user_id: '60317752' }, last_message: 'জামদানি শাড়ি – লাল ও সোনালি: ৳৬,৮০০। এখন স্টকে ৬টি আছে।', last_message_at: ago(300 * 60_000), message_count: 2 },
  { id: 'cv04', channel: 'playground', state: 'browsing', customer: { id: 'c90', display_name: null, channel_user_id: 'pg-m3k9x2a7f1' }, last_message: 'Sorry, I could not find that in our shop. Can I help with something else?', last_message_at: ago(8 * 3_600_000), message_count: 4 },
  { id: 'cv05', channel: 'telegram', state: 'browsing', customer: { id: 'c05', display_name: 'Arif Chowdhury', channel_user_id: '49001827' }, last_message: 'Kids panjabi 6Y er 2 ta pathan', last_message_at: ago(20 * 3_600_000), message_count: 6 },
  { id: 'cv06', channel: 'telegram', state: 'browsing', customer: { id: 'c06', display_name: 'Nadia Rahman', channel_user_id: '80455213' }, last_message: 'Thank you! Received the kurti today 💛', last_message_at: ago(1.3 * DAY), message_count: 9 },
  { id: 'cv07', channel: 'telegram', state: 'browsing', customer: { id: 'c07', display_name: 'Imran Hossain', channel_user_id: '33218840' }, last_message: 'Please cancel the shirt order', last_message_at: ago(1.8 * DAY), message_count: 5 },
];

// ---------- analytics ----------
function analytics(from, to) {
  const days = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY) days.push(new Date(t).toISOString().slice(0, 10));
  // Deterministic, gently rising series with a weekend bump.
  const ordersByDay = days.map((date, i) => {
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const n = Math.max(0, Math.round(4 + i * 0.12 + 3 * Math.sin(i * 0.9) + (dow === 5 || dow === 6 ? 3 : 0)));
    return { date, orders: n, revenue: n * (2100 + ((i * 37) % 600)) };
  });
  const totalOrders = ordersByDay.reduce((s, d) => s + d.orders, 0);
  const revenue = ordersByDay.reduce((s, d) => s + d.revenue, 0);
  const share = [0.24, 0.17, 0.14, 0.11, 0.08];
  const top = ['p01', 'p06', 'p04', 'p03', 'p08'].map((id, i) => {
    const quantity = Math.max(1, Math.round(totalOrders * share[i]));
    return { productId: id, name: byId[id].name, quantity, revenue: quantity * byId[id].price };
  });
  const low = products.filter((p) => p.stock_quantity <= 5).sort((a, b) => a.stock_quantity - b.stock_quantity);
  return {
    from,
    to,
    timezone: 'Asia/Dhaka',
    sales: { totalOrders, revenue, averageOrderValue: totalOrders ? Math.round(revenue / totalOrders) : 0, ordersByDay, topProducts: top },
    inventory: {
      lowStock: low.map((p) => ({ productId: p.id, name: p.name, sku: p.sku, stockQuantity: p.stock_quantity })),
      outOfStockCount: low.filter((p) => p.stock_quantity === 0).length,
      totalProducts: products.length,
    },
    bot: {
      conversations: Math.round(totalOrders * 2.6),
      customerMessages: Math.round(totalOrders * 11.4),
      conversionRate: 0.384,
      avgResponseMs: 1420,
      p95ResponseMs: 2210,
      fallbackRate: 0.063,
    },
  };
}

// ---------- playground ----------
export const playgroundScript = [
  {
    text: 'blue panjabi ache?',
    reply: { reply: 'Ji ache! Blue Cotton Panjabi — ৳1,850. Size M, L, XL available.', debug: { retrieved: [{ id: 'p01', name: 'Blue Cotton Panjabi', similarity: 0.86 }, { id: 'p03', name: 'Maroon Silk Panjabi', similarity: 0.61 }], timings: { retrievalMs: 142, llmMs: 1096, totalMs: 1281 }, intent: 'product_question', state: 'browsing' }, draft: null },
  },
  {
    text: 'XL ta 2 ta nibo',
    reply: { reply: 'Great choice! Blue Cotton Panjabi, size XL × 2 = ৳3,700.\nApnar naam, phone ar delivery address ta diben?', debug: { retrieved: [{ id: 'p01', name: 'Blue Cotton Panjabi', similarity: null }], timings: { retrievalMs: 0, llmMs: 1188, totalMs: 1214 }, intent: 'start_order', state: 'collecting_order' }, draft: { state: 'collecting_order', product_name: 'Blue Cotton Panjabi', quantity: 2, size: 'XL', color: 'blue', customer_name: null, phone: null, address: null } },
  },
  {
    text: 'Karim, 01700-000000, Mirpur 2, Dhaka',
    reply: { reply: 'Dhonnobad Karim! Order summary:\n• Blue Cotton Panjabi (XL) × 2 — ৳3,700\nDelivery: Mirpur 2, Dhaka\n\nConfirm korben? (yes / no)', debug: { retrieved: [{ id: 'p01', name: 'Blue Cotton Panjabi', similarity: null }], timings: { retrievalMs: 0, llmMs: 1342, totalMs: 1371 }, intent: 'provide_details', state: 'confirming_order' }, draft: { state: 'confirming_order', product_name: 'Blue Cotton Panjabi', quantity: 2, size: 'XL', color: 'blue', customer_name: 'Karim', phone: '01700-000000', address: 'Mirpur 2, Dhaka' } },
  },
];

// ---------- router ----------
/** Returns { status, body } for a request, or null to let it 404. `state.noStores` drives the create-store screen. */
export function route(method, url, state) {
  const u = new URL(url);
  const p = u.pathname;
  const qs = u.searchParams;
  const ok = (body) => ({ status: 200, body });

  if (p === '/api/auth/me') return ok(merchant);
  if (p === '/api/auth/login' || p === '/api/auth/signup') return ok({ token: 'mock-token', merchant });
  if (p === '/api/stores' && method === 'GET') return ok(state.noStores ? [] : [store]);

  const base = `/api/stores/${STORE_ID}`;
  if (p === base) return ok(store);
  if (p === `${base}/analytics/summary`) return ok(analytics(qs.get('from'), qs.get('to')));
  if (p === `${base}/products/categories`) return ok(categories);
  if (p === `${base}/products`) return ok({ items: products, total: products.length, page: 1, pageSize: 20 });
  const prod = p.match(new RegExp(`^${base}/products/(\\w+)$`));
  if (prod) return byId[prod[1]] ? ok(byId[prod[1]]) : { status: 404, body: { error: { message: 'Not found' } } };
  if (p === `${base}/orders`) {
    const status = qs.get('status');
    const items = status ? orders.filter((o) => o.status === status) : orders;
    return ok({ items, total: items.length, page: 1, pageSize: 20 });
  }
  const ord = p.match(new RegExp(`^${base}/orders/(\\w+)$`));
  if (ord) {
    const o = orders.find((x) => x.id === ord[1]);
    const c = customers.find((x) => x.id === o.customer_id);
    return ok({ ...o, customer: { id: c.id, channel: 'telegram', display_name: c.name, phone: c.phone, address: c.address }, conversation_id: o.id === 'o01' ? 'cv01' : null });
  }
  if (p === `${base}/conversations`) return ok({ items: conversations, total: conversations.length, page: 1, pageSize: 100 });
  const tr = p.match(new RegExp(`^${base}/conversations/(\\w+)/messages$`));
  if (tr) return ok({ items: transcripts[tr[1]] ?? [] });
  if (p === `${base}/playground/chat`) {
    const step = playgroundScript[state.playgroundStep++ % playgroundScript.length];
    return ok(step.reply);
  }
  return null;
}
