# AstroCommerce — Data Models & Relations

All data lives in a single PostgreSQL 16 database with the `pgvector` extension.
The schema is defined in Drizzle at [`backend/src/db/schema.ts`](backend/src/db/schema.ts);
migrations are in [`backend/src/db/migrations/`](backend/src/db/migrations/).

There are **8 tables** and **4 enums**.

| Table | Purpose | Store-scoped? |
|---|---|---|
| `merchants` | Dashboard user accounts (login) | No (top-level owner) |
| `stores` | A shop with its own catalog and bot | Is the tenant |
| `products` | Catalog items, including their RAG embedding | Yes (`store_id`) |
| `customers` | End-users who message a store's bot | Yes (`store_id`) |
| `conversations` | One chat thread between a customer and a store bot | Yes (`store_id`) |
| `messages` | Individual chat messages | Yes (`store_id`) |
| `orders` | Orders placed through the chat | Yes (`store_id`) |
| `order_items` | Line items of an order | Through `orders` |

---

## Entity-relationship diagram

```mermaid
erDiagram
    merchants ||--o{ stores : owns
    stores ||--o{ products : sells
    stores ||--o{ customers : has
    stores ||--o{ conversations : has
    stores ||--o{ messages : has
    stores ||--o{ orders : receives
    customers ||--o{ conversations : participates_in
    customers ||--o{ orders : places
    conversations ||--o{ messages : contains
    conversations |o--o{ orders : "may originate"
    orders ||--|{ order_items : contains
    products ||--o{ order_items : "referenced by"

    merchants {
        uuid id PK
        text name
        text email UK
        text password_hash
    }
    stores {
        uuid id PK
        uuid merchant_id FK
        text name
        text slug UK
        text currency
        text bot_persona
        text telegram_bot_token
        text telegram_webhook_secret
    }
    products {
        uuid id PK
        uuid store_id FK
        text name
        text sku
        numeric price
        int stock_quantity
        jsonb attributes
        bool is_active
        vector embedding
    }
    customers {
        uuid id PK
        uuid store_id FK
        channel channel
        text channel_user_id
        text display_name
        text phone
        text address
    }
    conversations {
        uuid id PK
        uuid store_id FK
        uuid customer_id FK
        channel channel
        conversation_state state
        jsonb state_data
    }
    messages {
        uuid id PK
        uuid store_id FK
        uuid conversation_id FK
        message_role role
        text content
        jsonb metadata
    }
    orders {
        uuid id PK
        uuid store_id FK
        uuid customer_id FK
        uuid conversation_id FK "nullable"
        int order_number
        order_status status
        numeric total_amount
    }
    order_items {
        uuid id PK
        uuid order_id FK
        uuid product_id FK
        text product_name
        numeric unit_price
        int quantity
    }
```

---

## Common conventions

- **Primary keys**: every table has `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`.
- **Timestamps**: every table has `created_at` and `updated_at` (`timestamptz`, default `now()`). Drizzle refreshes `updated_at` on each update.
- **Money**: `numeric(12, 2)`. Drizzle returns these as strings; the code converts with `Number(...)` when doing math.
- **Foreign keys**: all are `ON DELETE NO ACTION` (rows can't be deleted while referenced), except `order_items.order_id`, which is `ON DELETE CASCADE`.
- **Multi-tenancy**: every store-owned table carries `store_id`, and every query filters on it. `store_id` always comes from the authenticated merchant's store or the verified webhook, never from a request body. `order_items` has no `store_id` of its own; it is reached only through its parent `orders` row.

---

## Enums

| Enum | Values | Used by |
|---|---|---|
| `channel` | `telegram`, `messenger`, `whatsapp`, `playground` | `customers.channel`, `conversations.channel` |
| `conversation_state` | `browsing`, `collecting_order`, `confirming_order` | `conversations.state` |
| `message_role` | `customer`, `assistant` | `messages.role` |
| `order_status` | `pending`, `confirmed`, `shipped`, `delivered`, `cancelled` | `orders.status` |

`playground` is the channel used by the dashboard's in-app bot tester, so test chats are stored like real ones but are easy to tell apart.

---

## Tables

### `merchants`

A person who logs into the dashboard.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | PK |
| `name` | text | required |
| `email` | text | required, **unique**, CHECK `email = lower(email)` |
| `password_hash` | text | bcrypt hash; never returned by the API |

**Relations:** one merchant → many `stores`.

### `stores`

The tenant. Each store has its own catalog, customers, conversations, orders and Telegram bot.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | PK |
| `merchant_id` | uuid | FK → `merchants.id`, indexed |
| `name` | text | required |
| `slug` | text | required, **globally unique** |
| `currency` | text | default `'BDT'` |
| `bot_persona` | text | optional extra tone instructions added to the bot prompt |
| `telegram_bot_token` | text | secret; never logged |
| `telegram_webhook_secret` | text | used to verify incoming Telegram webhooks and resolve the store |

**Relations:** belongs to one merchant; has many `products`, `customers`, `conversations`, `messages`, `orders`.

The store row is also locked (`SELECT … FOR UPDATE`) while an order is created, so per-store order numbers are allocated one at a time.

### `products`

A catalog item plus its embedding for retrieval.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | PK |
| `store_id` | uuid | FK → `stores.id`, indexed |
| `name` | text | required |
| `description` | text | optional |
| `category` | text | optional |
| `price` | numeric(12,2) | required |
| `sku` | text | required; **unique per store** (`store_id, sku`) |
| `stock_quantity` | integer | default `0`, CHECK `>= 0` |
| `attributes` | jsonb | free-form, e.g. sizes, colors, material, tags |
| `image_url` | text | optional |
| `is_active` | boolean | default `true`; inactive products can't be ordered |
| `embedding` | vector(768) | from `text-embedding-3-small` (768 dims); HNSW index with `vector_cosine_ops` |
| `embedding_text` | text | the exact text that was embedded |
| `embedding_updated_at` | timestamptz | when the embedding was last refreshed |

**How the embedding columns work:** `embedding_text` is built from name, category, description and attributes (see `buildEmbeddingText` in `backend/src/modules/products/embedding.util.ts`). When a product changes, the new text is compared with the stored `embedding_text`; it is only re-embedded if they differ. Retrieval ranks by cosine distance (`embedding <=> query`), always filtered by `store_id`.

**Deletion:** a product that has never been ordered is hard-deleted. A product referenced by any `order_items` row is archived instead (`is_active = false`), because the FK prevents deletion.

**Relations:** belongs to one store; referenced by many `order_items`.

### `customers`

Someone chatting with a store's bot. Identity is per store and per channel.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | PK |
| `store_id` | uuid | FK → `stores.id`, indexed |
| `channel` | channel | which messaging platform |
| `channel_user_id` | text | the platform's user id (e.g. Telegram chat/user id) |
| `display_name` | text | optional |
| `phone` | text | optional; never logged in full |
| `address` | text | optional |

**Unique:** (`store_id`, `channel`, `channel_user_id`). The same Telegram user talking to two different stores is two separate customer rows.

`display_name`, `phone` and `address` are overwritten with the details from the customer's most recent order, so the bot can pre-fill them next time (the customer still has to confirm them).

**Relations:** belongs to one store; has many `conversations` and `orders`.

### `conversations`

A chat thread between one customer and one store. It also holds the order state machine.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | PK |
| `store_id` | uuid | FK → `stores.id`, indexed |
| `customer_id` | uuid | FK → `customers.id`, indexed |
| `channel` | channel | |
| `state` | conversation_state | default `browsing` |
| `state_data` | jsonb | default `{}`; working memory for the flow (below) |
| `last_message_at` | timestamptz | used to sort the dashboard inbox |

**`state_data` shape** (managed by `ChatService` / `OrderFlowService`):

```jsonc
{
  "lastProductIds": ["<uuid>", "..."],   // products shown last turn, carried into the next turn's context
  "draftOrder": {                         // present only while an order is being collected
    "productId": "<uuid>",
    "quantity": 2,
    "size": "M",
    "color": "black",
    "customerName": "...",
    "phone": "...",
    "address": "...",
    "unconfirmed": ["phone", "address"],  // fields pre-filled from the customer record, not yet confirmed
    "prefillAsked": true                  // the "are these details correct?" question was sent
  }
}
```

**State machine:**

```mermaid
stateDiagram-v2
    [*] --> browsing
    browsing --> collecting_order : customer wants to buy
    collecting_order --> confirming_order : all fields collected
    confirming_order --> collecting_order : customer changes a detail
    confirming_order --> browsing : confirmed (order placed) or cancelled
    collecting_order --> browsing : customer cancels
```

**Relations:** belongs to one store and one customer; has many `messages`; may be linked from `orders`.

### `messages`

A single message in a conversation.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | PK |
| `store_id` | uuid | FK → `stores.id` |
| `conversation_id` | uuid | FK → `conversations.id` |
| `role` | message_role | `customer` or `assistant` |
| `content` | text | required |
| `image_url` | text | set when the customer sent a photo |
| `metadata` | jsonb | assistant-message diagnostics (below) |

**Indexes:** `store_id`; (`conversation_id`, `created_at`) for loading a thread in order; (`store_id`, `created_at`) for analytics over time.

**`metadata` shape** (assistant messages):

```jsonc
{
  "retrievedProductIds": ["<uuid>"],  // products the RAG step returned
  "similarities": [0.83],            // cosine similarity, same order as above
  "timings": { /* per-step latency in ms */ },
  "intent": "...",
  "state": "browsing",               // conversation state after this turn
  "orderNumber": 42,                 // only when this turn placed an order
  "fallback": true                   // only when the reply was the polite fallback after an error
}
```

The dashboard's conversation view uses this to show which products the bot retrieved for each reply.

**Relations:** belongs to one store and one conversation.

### `orders`

An order created by backend code (never by the LLM) after validation.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | PK |
| `store_id` | uuid | FK → `stores.id`, indexed |
| `customer_id` | uuid | FK → `customers.id`, indexed |
| `conversation_id` | uuid | FK → `conversations.id`, **nullable** |
| `order_number` | integer | sequential per store, starting at 1; **unique per store** (`store_id, order_number`) |
| `status` | order_status | default `confirmed` |
| `customer_name` | text | snapshot at order time |
| `phone` | text | snapshot at order time |
| `delivery_address` | text | snapshot at order time |
| `total_amount` | numeric(12,2) | `unit_price × quantity`, computed by the backend |

Contact details are copied onto the order so later edits to the `customers` row don't change past orders.

**Status transitions** (enforced by `ALLOWED_TRANSITIONS` in `backend/src/modules/orders/orders.service.ts`):

```mermaid
stateDiagram-v2
    [*] --> confirmed
    confirmed --> shipped
    confirmed --> cancelled
    shipped --> delivered
    shipped --> cancelled
    delivered --> [*]
    cancelled --> [*]
```

`pending` exists in the enum but nothing creates or leaves it today; chat orders are created directly as `confirmed`. Cancelling an order adds each item's quantity back to `products.stock_quantity` in the same transaction, with the order row locked so a double cancel can't restock twice.

**Relations:** belongs to one store and one customer, optionally one conversation; has one or more `order_items`.

### `order_items`

Line items of an order. Product details are snapshotted.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | PK |
| `order_id` | uuid | FK → `orders.id`, **ON DELETE CASCADE**, indexed |
| `product_id` | uuid | FK → `products.id`, indexed |
| `product_name` | text | snapshot at order time |
| `unit_price` | numeric(12,2) | snapshot at order time |
| `quantity` | integer | CHECK `> 0` |
| `size` | text | optional chosen variant (added in migration `0001`) |
| `color` | text | optional chosen variant (added in migration `0001`) |

The chat flow currently creates exactly one item per order, but the schema allows many.

**Relations:** belongs to one order; references one product.

---

## How an order is written

`OrdersService.placeOrder` is the only code path that creates orders. In one transaction it:

1. Locks the `stores` row (`FOR UPDATE`) to serialise order-number allocation.
2. Locks the `products` row (`FOR UPDATE`), filtered by `id` **and** `store_id`.
3. Rejects the order if the product is missing, inactive, or has less stock than requested.
4. Decrements `stock_quantity`.
5. Computes `order_number = coalesce(max(order_number), 0) + 1` for the store.
6. Inserts the `orders` row and its `order_items` row (with name/price snapshot).
7. Updates the `customers` row with the name, phone and address just used.

If any step fails, nothing is written. The `stock_quantity >= 0` CHECK is a second line of defence against overselling.

---

## Migration history

| Migration | Change |
|---|---|
| `0000_init.sql` | `vector` extension, all enums, all tables, FKs and indexes (incl. HNSW) |
| `0001_order_item_variant.sql` | Adds `order_items.size` and `order_items.color` |
| `0002_messages_store_created_idx.sql` | Adds index `messages (store_id, created_at)` for analytics |
