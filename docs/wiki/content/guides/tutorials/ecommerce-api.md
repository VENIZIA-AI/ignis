---
title: Building an E-commerce API
description: Build a transactional e-commerce backend with products, carts, orders, row-locked stock reservation, and exact decimal money math.
difficulty: intermediate
---

# Building an E-commerce API

How do you keep inventory, carts, and orders consistent when two shoppers buy the last item at the same time? Think of checkout like a bank transfer: you lock the rows, check balances, debit stock, and write the order inside one database transaction - and you never use JavaScript floats for money.

This tutorial builds on [Building a CRUD API](./building-a-crud-api) and assumes you already have a running project with `PostgresDataSource` and [JWT authentication](/extensions/components/authentication/) configured.

## 1. Define the models

Each model exports a plain Drizzle table first, then wraps it with `ModelFactory.defineEntity`. Use `decimal(10, 2)` for prices and totals so PostgreSQL stores exact decimal strings.

Create `src/models/product.model.ts`:

```typescript
// src/models/product.model.ts
import { model } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TEntityObject,
} from '@venizia/ignis-connectors/postgres';
import { boolean, decimal, integer, pgTable, text, varchar } from 'drizzle-orm/pg-core';

export const productTable = pgTable('Product', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  name: varchar('name', { length: 255 }).notNull(),
  description: text('description'),
  price: decimal('price', { precision: 10, scale: 2 }).notNull(),
  stock: integer('stock').default(0).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  categoryId: text('category_id'),
});

@model()
export class Product extends ModelFactory.defineEntity({ table: productTable }) {}

export type TProduct = TEntityObject<typeof Product>;
```

Create `src/models/cart.model.ts` (unique indexes on `Cart.userId` and `(CartItem.cartId, CartItem.productId)` prevent duplicate rows under concurrent requests):

```typescript
// src/models/cart.model.ts
import { model } from '@venizia/ignis';
import {
  many,
  ModelFactory,
  one,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TEntityObject,
} from '@venizia/ignis-connectors/postgres';
import { integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { productTable } from './product.model';

export const cartTable = pgTable(
  'Cart',
  {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    ...PostgresTzEnricher.generateColumnDefs(),
    userId: text('user_id').notNull(),
  },
  (table) => {
    return [uniqueIndex('cart_user_id_idx').on(table.userId)];
  },
);

export const cartItemTable = pgTable(
  'CartItem',
  {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    ...PostgresTzEnricher.generateColumnDefs(),
    cartId: text('cart_id').notNull(),
    productId: text('product_id').notNull(),
    quantity: integer('quantity').default(1).notNull(),
  },
  (table) => {
    return [uniqueIndex('cart_item_cart_product_idx').on(table.cartId, table.productId)];
  },
);

@model()
export class Cart extends ModelFactory.defineEntity({
  table: cartTable,
  relations: () => {
    return { items: many(cartItemTable, { relationName: 'cart' }) };
  },
}) {}

@model()
export class CartItem extends ModelFactory.defineEntity({
  table: cartItemTable,
  relations: () => {
    return {
      cart: one(cartTable, {
        fields: [cartItemTable.cartId],
        references: [cartTable.id],
      }),
      product: one(productTable, {
        fields: [cartItemTable.productId],
        references: [productTable.id],
      }),
    };
  },
}) {}

export type TCart = TEntityObject<typeof Cart>;
export type TCartItem = TEntityObject<typeof CartItem>;
```

Create `src/models/order.model.ts`:

```typescript
// src/models/order.model.ts
import { model, Statuses } from '@venizia/ignis';
import {
  many,
  ModelFactory,
  one,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TEntityObject,
} from '@venizia/ignis-connectors/postgres';
import { ConstClass, type TConstValue } from '@venizia/ignis-helpers';
import { decimal, integer, jsonb, pgTable, text, varchar } from 'drizzle-orm/pg-core';
import { productTable } from './product.model';

export class OrderStatuses extends ConstClass {
  static readonly PENDING = Statuses.PENDING;
  static readonly CONFIRMED = Statuses.CONFIRMED;
  static readonly CANCELLED = Statuses.CANCELLED;
}

export type TOrderStatus = TConstValue<typeof OrderStatuses>;

export const orderTable = pgTable('Order', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  userId: text('user_id').notNull(),
  email: varchar('email', { length: 255 }).notNull(),
  status: varchar('status', { length: 50 })
    .$type<TOrderStatus>()
    .default(OrderStatuses.PENDING)
    .notNull(),
  subtotal: decimal('subtotal', { precision: 10, scale: 2 }).notNull(),
  tax: decimal('tax', { precision: 10, scale: 2 }).default('0.00').notNull(),
  shipping: decimal('shipping', { precision: 10, scale: 2 }).default('0.00').notNull(),
  total: decimal('total', { precision: 10, scale: 2 }).notNull(),
  shippingAddress: jsonb('shipping_address').notNull(),
  paymentIntentId: varchar('payment_intent_id', { length: 255 }),
});

export const orderItemTable = pgTable('OrderItem', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  orderId: text('order_id').notNull(),
  productId: text('product_id').notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  price: decimal('price', { precision: 10, scale: 2 }).notNull(),
  quantity: integer('quantity').notNull(),
});

@model()
export class Order extends ModelFactory.defineEntity({
  table: orderTable,
  relations: () => {
    return { items: many(orderItemTable, { relationName: 'order' }) };
  },
}) {}

@model()
export class OrderItem extends ModelFactory.defineEntity({
  table: orderItemTable,
  relations: () => {
    return {
      order: one(orderTable, {
        fields: [orderItemTable.orderId],
        references: [orderTable.id],
      }),
      product: one(productTable, {
        fields: [orderItemTable.productId],
        references: [productTable.id],
      }),
    };
  },
}) {}

export type TOrder = TEntityObject<typeof Order>;
export type TOrderItem = TEntityObject<typeof OrderItem>;
```

## 2. Create thin repositories

Keep one constructor-free repository per table and coordinate cross-table writes in services. Reuse `PostgresDataSource` from [Building a CRUD API](./building-a-crud-api#_3-configure-the-datasource).

Create `src/repositories/ecommerce.repositories.ts` (or split into one file per model):

```typescript
// src/repositories/ecommerce.repositories.ts
import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import { Cart, CartItem, type cartItemTable, type cartTable } from '#src/models/cart.model';
import { Order, OrderItem, type orderItemTable, type orderTable } from '#src/models/order.model';
import { Product, type productTable } from '#src/models/product.model';
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

@repository({ model: Product, dataSource: PostgresDataSource })
export class ProductRepository extends DefaultCRUDRepository<typeof productTable> {}

@repository({ model: Cart, dataSource: PostgresDataSource })
export class CartRepository extends DefaultCRUDRepository<typeof cartTable> {}

@repository({ model: CartItem, dataSource: PostgresDataSource })
export class CartItemRepository extends DefaultCRUDRepository<typeof cartItemTable> {}

@repository({ model: Order, dataSource: PostgresDataSource })
export class OrderRepository extends DefaultCRUDRepository<typeof orderTable> {}

@repository({ model: OrderItem, dataSource: PostgresDataSource })
export class OrderItemRepository extends DefaultCRUDRepository<typeof orderItemTable> {}
```

## 3. Exact money math with `Numeric`

JavaScript floats drift on common prices (`0.07 * 3` produces `0.21000000000000002`, `0.29 * 100` produces `28.999999999999996`). Use `Numeric` from `@venizia/ignis-helpers/numeric` to compute exact decimal totals on `bigint` units.

Create `src/common/money.ts`:

```typescript
// src/common/money.ts
import { Numeric, NumericRounding } from '@venizia/ignis-helpers/numeric';

export const Money = Numeric.define({ digit: 2, rounding: NumericRounding.HALF_EVEN });
export const Count = Numeric.define({ digit: 0, rounding: NumericRounding.HALF_EVEN });

const TAX_NUM = Count.fromUnits({ units: 10n });
const TAX_DEN = Count.fromUnits({ units: 100n });
const FREE_SHIPPING_THRESHOLD = Money.parse({ input: '100.00' });
const FLAT_SHIPPING = Money.parse({ input: '10.00' });
const ZERO = Money.parse({ input: '0.00' });

export class Pricing {
  static calculateOrderTotals(opts: {
    lines: Array<{ unitPrice: string; quantity: number }>;
  }): {
    subtotal: string;
    tax: string;
    shipping: string;
    total: string;
    totalCents: number;
  } {
    const lineTotals = opts.lines.map((line) => {
      return Money.parse({ input: line.unitPrice }).mul({
        by: Count.fromUnits({ units: BigInt(line.quantity) }),
      });
    });

    const subtotal = Money.sum({ values: lineTotals });
    const tax = subtotal.ratio({ num: TAX_NUM, den: TAX_DEN });
    const shipping = subtotal.compare({ other: FREE_SHIPPING_THRESHOLD }) > 0 ? ZERO : FLAT_SHIPPING;
    const total = Money.sum({ values: [subtotal, tax, shipping] });

    return {
      subtotal: subtotal.toString(),
      tax: tax.toString(),
      shipping: shipping.toString(),
      total: total.toString(),
      totalCents: Number(total.units),
    };
  }
}
```

## 4. Services: payment, cart, and transactional orders

### Payment service

Keep payment provider calls behind a service that reads secrets via `AppEnvs.getRequired`. Never hardcode API keys in source files.

Create `src/services/payment.service.ts`:

```typescript
// src/services/payment.service.ts
import { BaseService, service } from '@venizia/ignis';
import { AppEnvs, getError, HTTP } from '@venizia/ignis-helpers';

const PAYMENT_TIMEOUT_MS = 10_000;

export interface IPaymentIntent {
  id: string;
  clientSecret: string;
}

@service()
export class PaymentService extends BaseService {
  private readonly apiKey: string;
  private readonly apiBaseUrl: string;

  constructor() {
    super({ scope: PaymentService.name });
    this.apiKey = AppEnvs.getRequired('APP_ENV_PAYMENT_API_KEY');
    this.apiBaseUrl = AppEnvs.getRequired('APP_ENV_PAYMENT_API_URL');
  }

  async createPaymentIntent(opts: {
    orderId: string;
    amountCents: number;
    currency: string;
  }): Promise<IPaymentIntent> {
    const response = await fetch(`${this.apiBaseUrl}/payment-intents`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': opts.orderId,
      },
      body: JSON.stringify(opts),
      signal: AbortSignal.timeout(PAYMENT_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.BadGateway,
        message: 'Failed to create payment intent',
      });
    }

    const body: { id: string; clientSecret: string } = await response.json();
    return body;
  }

  async verifyPayment(opts: { paymentIntentId: string }): Promise<boolean> {
    const response = await fetch(
      `${this.apiBaseUrl}/payment-intents/${encodeURIComponent(opts.paymentIntentId)}`,
      {
        headers: { Authorization: `Bearer ${this.apiKey}` },
        signal: AbortSignal.timeout(PAYMENT_TIMEOUT_MS),
      },
    );

    if (!response.ok) {
      return false;
    }

    const body: { status: string } = await response.json();
    return body.status === 'succeeded';
  }
}
```

### Cart service

Scope every cart operation to the authenticated `userId`. Pass explicit `limit` on `find()` calls - omitting `limit` defaults to `10` rows (`DEFAULT_LIMIT`), which would silently truncate larger carts.

Create `src/services/cart.service.ts`:

```typescript
// src/services/cart.service.ts
import { Count, Money } from '#src/common/money';
import {
  CartItemRepository,
  CartRepository,
  ProductRepository,
} from '#src/repositories/ecommerce.repositories';
import { BaseService, inject, service } from '@venizia/ignis';
import { getError, HTTP } from '@venizia/ignis-helpers';

const MAX_CART_ITEMS = 100;

@service()
export class CartService extends BaseService {
  constructor(
    @inject({ target: CartRepository })
    private cartRepository: CartRepository,
    @inject({ target: CartItemRepository })
    private cartItemRepository: CartItemRepository,
    @inject({ target: ProductRepository })
    private productRepository: ProductRepository,
  ) {
    super({ scope: CartService.name });
  }

  async getOrCreateCart(opts: { userId: string }) {
    const existing = await this.cartRepository.findOne({
      filter: { where: { userId: opts.userId } },
    });

    if (existing) {
      return existing;
    }

    // Two first-time requests for the same user can race here; the unique index on Cart.userId
    // prevents duplicate carts (use upsert() or catch the unique-violation error to retry findOne).
    const { data } = await this.cartRepository.create({
      data: { userId: opts.userId },
    });

    return data;
  }

  async addItem(opts: { userId: string; productId: string; quantity: number }) {
    const product = await this.productRepository.findById({ id: opts.productId });

    if (!product || !product.isActive) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.NotFound,
        message: 'Product not available',
      });
    }

    const cart = await this.getOrCreateCart({ userId: opts.userId });
    // Note: concurrent addItem calls for the same (cartId, productId) can race here (either hitting
    // the unique index on cart_item_cart_product_idx or losing a quantity increment). Wrap in
    // runInTransaction with a row lock on Cart (or an atomic upsert) in high-concurrency production apps.
    const existingItem = await this.cartItemRepository.findOne({
      filter: { where: { cartId: cart.id, productId: opts.productId } },
    });

    const nextQuantity = (existingItem?.quantity ?? 0) + opts.quantity;

    if (product.stock < nextQuantity) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.BadRequest,
        message: 'Insufficient stock',
      });
    }

    if (existingItem) {
      await this.cartItemRepository.updateById({
        id: existingItem.id,
        data: { quantity: nextQuantity },
      });
    } else {
      const itemCount = await this.cartItemRepository.count({
        where: { cartId: cart.id },
      });

      if (itemCount.count >= MAX_CART_ITEMS) {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_4.BadRequest,
          message: `Cart cannot exceed ${MAX_CART_ITEMS} items`,
        });
      }

      await this.cartItemRepository.create({
        data: { cartId: cart.id, productId: opts.productId, quantity: opts.quantity },
      });
    }

    return this.getCartSummary({ userId: opts.userId });
  }

  async removeItem(opts: { userId: string; productId: string }) {
    const cart = await this.cartRepository.findOne({
      filter: { where: { userId: opts.userId } },
    });

    if (!cart) {
      return;
    }

    await this.cartItemRepository.deleteBy({
      where: { cartId: cart.id, productId: opts.productId },
    });
  }

  async getCartSummary(opts: { userId: string }) {
    const cart = await this.getOrCreateCart({ userId: opts.userId });
    const items = await this.cartItemRepository.find({
      filter: { where: { cartId: cart.id }, limit: MAX_CART_ITEMS },
    });

    if (items.length === 0) {
      return { cartId: cart.id, items: [], subtotal: '0.00', itemCount: 0 };
    }

    const productIds = items.map((item) => {
      return item.productId;
    });
    const products = await this.productRepository.find({
      filter: { where: { id: { inq: productIds } }, limit: productIds.length },
    });
    const productById = new Map(
      products.map((product) => {
        return [product.id, product];
      }),
    );

    const lineTotals = [];
    const detailedItems = [];
    let itemCount = 0;

    for (const item of items) {
      const product = productById.get(item.productId);

      if (!product) {
        continue;
      }

      const lineTotal = Money.parse({ input: product.price }).mul({
        by: Count.fromUnits({ units: BigInt(item.quantity) }),
      });
      lineTotals.push(lineTotal);
      itemCount += item.quantity;
      detailedItems.push({
        productId: item.productId,
        name: product.name,
        price: product.price,
        quantity: item.quantity,
        lineTotal: lineTotal.toString(),
      });
    }

    return {
      cartId: cart.id,
      items: detailedItems,
      subtotal: Money.sum({ values: lineTotals }).toString(),
      itemCount,
    };
  }
}
```

### Order service with transactions and row locks

Lock product rows with `LockStrengths.UPDATE` (`SELECT ... FOR UPDATE`) inside `runInTransaction` so concurrent checkouts serialize on the same product and cannot oversell stock. Sort items by `productId` before locking so two multi-item orders never deadlock. Keep external payment API calls outside the database transaction so network latency never holds row locks.

Create `src/services/order.service.ts`:

```typescript
// src/services/order.service.ts
import { Pricing } from '#src/common/money';
import { OrderStatuses } from '#src/models/order.model';
import {
  CartItemRepository,
  CartRepository,
  OrderItemRepository,
  OrderRepository,
  ProductRepository,
} from '#src/repositories/ecommerce.repositories';
import { PaymentService } from '#src/services/payment.service';
import { BaseService, inject, LockStrengths, service } from '@venizia/ignis';
import { getError, HTTP } from '@venizia/ignis-helpers';

export interface IShippingAddress {
  name: string;
  line1: string;
  city: string;
  postalCode: string;
  country: string;
}

const MAX_ORDER_ITEMS = 100;

@service()
export class OrderService extends BaseService {
  constructor(
    @inject({ target: OrderRepository })
    private orderRepository: OrderRepository,
    @inject({ target: OrderItemRepository })
    private orderItemRepository: OrderItemRepository,
    @inject({ target: CartRepository })
    private cartRepository: CartRepository,
    @inject({ target: CartItemRepository })
    private cartItemRepository: CartItemRepository,
    @inject({ target: ProductRepository })
    private productRepository: ProductRepository,
    @inject({ target: PaymentService })
    private paymentService: PaymentService,
  ) {
    super({ scope: OrderService.name });
  }

  async createOrder(opts: {
    userId: string;
    email: string;
    shippingAddress: IShippingAddress;
  }) {
    const { order, totalCents } = await this.orderRepository.runInTransaction({
      execute: async ({ transaction }) => {
        // Lock the Cart row first so two concurrent checkouts serialize instead of double-reserving stock.
        const cart = await this.cartRepository.findOne({
          filter: { where: { userId: opts.userId } },
          options: { transaction, lock: { strength: LockStrengths.UPDATE } },
        });

        if (!cart) {
          throw getError({ statusCode: HTTP.ResultCodes.RS_4.BadRequest, message: 'Cart is empty' });
        }

        const cartItems = await this.cartItemRepository.find({
          filter: { where: { cartId: cart.id }, limit: MAX_ORDER_ITEMS },
          options: { transaction },
        });

        if (cartItems.length === 0) {
          throw getError({ statusCode: HTTP.ResultCodes.RS_4.BadRequest, message: 'Cart is empty' });
        }

        // Lock products in locale-independent productId order to prevent deadlocks.
        const sortedItems = [...cartItems].sort((a, b) => {
          if (a.productId < b.productId) {
            return -1;
          }

          if (a.productId > b.productId) {
            return 1;
          }

          return 0;
        });

        const reservedLines: Array<{
          productId: string;
          name: string;
          unitPrice: string;
          quantity: number;
        }> = [];

        for (const item of sortedItems) {
          const product = await this.productRepository.findById({
            id: item.productId,
            options: { transaction, lock: { strength: LockStrengths.UPDATE } },
          });

          if (!product || !product.isActive || product.stock < item.quantity) {
            throw getError({
              statusCode: HTTP.ResultCodes.RS_4.Conflict,
              message: `Insufficient stock for product ${item.productId}`,
            });
          }

          await this.productRepository.updateById({
            id: product.id,
            data: { stock: product.stock - item.quantity },
            options: { transaction },
          });

          reservedLines.push({
            productId: product.id,
            name: product.name,
            unitPrice: product.price,
            quantity: item.quantity,
          });
        }

        const totals = Pricing.calculateOrderTotals({ lines: reservedLines });

        const { data: createdOrder } = await this.orderRepository.create({
          data: {
            userId: opts.userId,
            email: opts.email,
            status: OrderStatuses.PENDING,
            subtotal: totals.subtotal,
            tax: totals.tax,
            shipping: totals.shipping,
            total: totals.total,
            shippingAddress: opts.shippingAddress,
          },
          options: { transaction },
        });

        await this.orderItemRepository.createAll({
          data: reservedLines.map((line) => {
            return {
              orderId: createdOrder.id,
              productId: line.productId,
              name: line.name,
              price: line.unitPrice,
              quantity: line.quantity,
            };
          }),
          options: { transaction },
        });

        // Delete only the ordered items so items beyond MAX_ORDER_ITEMS are never wiped silently.
        await this.cartItemRepository.deleteBy({
          where: {
            cartId: cart.id,
            id: {
              inq: cartItems.map((item) => {
                return item.id;
              }),
            },
          },
          options: { transaction },
        });

        return { order: createdOrder, totalCents: totals.totalCents };
      },
    });

    // External HTTP call runs after commit so DB row locks are never held across network I/O.
    // In production, expire unpaid PENDING orders in a background job to release stock.
    const paymentIntent = await this.paymentService.createPaymentIntent({
      orderId: order.id,
      amountCents: totalCents,
      currency: 'usd',
    });

    const { data: updatedOrder } = await this.orderRepository.updateById({
      id: order.id,
      data: { paymentIntentId: paymentIntent.id },
    });

    return { order: updatedOrder, clientSecret: paymentIntent.clientSecret };
  }

  async confirmPayment(opts: { userId: string; orderId: string; paymentIntentId: string }) {
    const existing = await this.orderRepository.findOne({
      filter: { where: { id: opts.orderId, userId: opts.userId } },
    });

    if (!existing) {
      throw getError({ statusCode: HTTP.ResultCodes.RS_4.NotFound, message: 'Order not found' });
    }

    if (existing.paymentIntentId !== opts.paymentIntentId) {
      throw getError({ statusCode: HTTP.ResultCodes.RS_4.BadRequest, message: 'Invalid payment' });
    }

    const isPaid = await this.paymentService.verifyPayment({
      paymentIntentId: opts.paymentIntentId,
    });

    if (!isPaid) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.BadRequest,
        message: 'Payment not confirmed',
      });
    }

    return this.orderRepository.runInTransaction({
      execute: async ({ transaction }) => {
        const locked = await this.orderRepository.findById({
          id: opts.orderId,
          options: { transaction, lock: { strength: LockStrengths.UPDATE } },
        });

        if (!locked || locked.userId !== opts.userId) {
          throw getError({ statusCode: HTTP.ResultCodes.RS_4.NotFound, message: 'Order not found' });
        }

        if (locked.status === OrderStatuses.CONFIRMED) {
          return locked;
        }

        if (locked.status !== OrderStatuses.PENDING) {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_4.Conflict,
            message: 'Order can no longer be paid',
          });
        }

        const { data } = await this.orderRepository.updateById({
          id: locked.id,
          data: { status: OrderStatuses.CONFIRMED },
          options: { transaction },
        });

        return data;
      },
    });
  }

  async getOrderById(opts: { userId: string; orderId: string }) {
    const order = await this.orderRepository.findOne({
      filter: { where: { id: opts.orderId, userId: opts.userId } },
    });

    if (!order) {
      throw getError({ statusCode: HTTP.ResultCodes.RS_4.NotFound, message: 'Order not found' });
    }

    const items = await this.orderItemRepository.find({
      filter: { where: { orderId: order.id }, limit: MAX_ORDER_ITEMS },
    });

    return { ...order, items };
  }
}
```

## 5. Controllers

Declare route configs with `satisfies Record<string, IAuthRouteConfig>` and bind them with `bindRoute` so `context.req.valid(...)` infers types automatically without type arguments or casts.

### Public catalog controller

Create `src/controllers/product/product.controller.ts`:

```typescript
// src/controllers/product/product.controller.ts
import { ProductRepository } from '#src/repositories/ecommerce.repositories';
import { z } from '@hono/zod-openapi';
import {
  BaseRESTController,
  controller,
  type IAuthRouteConfig,
  inject,
  OpenAPIResponse,
} from '@venizia/ignis';
import type { TWhere } from '@venizia/ignis-filter';
import { getError, HTTP } from '@venizia/ignis-helpers';

const ProductResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  price: z.string(),
  stock: z.number(),
  isActive: z.boolean(),
  categoryId: z.string().nullable(),
});

const ProductRoutes = {
  LIST: {
    method: HTTP.Methods.GET,
    path: '/',
    request: {
      query: z.object({
        categoryId: z.string().optional(),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        offset: z.coerce.number().int().min(0).default(0),
      }),
    },
    responses: OpenAPIResponse.json({
      description: 'Active products',
      schema: z.object({
        products: z.array(ProductResponseSchema),
        count: z.number(),
      }),
    }),
  },
  GET_BY_ID: {
    method: HTTP.Methods.GET,
    path: '/{id}',
    request: {
      params: z.object({ id: z.string() }),
    },
    responses: OpenAPIResponse.json({
      description: 'Product details',
      schema: ProductResponseSchema,
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/products' })
export class ProductController extends BaseRESTController {
  constructor(
    @inject({ target: ProductRepository })
    private productRepository: ProductRepository,
  ) {
    super({ scope: ProductController.name });
  }

  override binding() {
    this.bindRoute({ configs: ProductRoutes.LIST }).to({
      handler: async (context) => {
        const { categoryId, limit, offset } = context.req.valid('query');
        const where: TWhere = { isActive: true };

        if (categoryId) {
          where.categoryId = categoryId;
        }

        const products = await this.productRepository.find({
          filter: { where, order: ['createdAt DESC'], limit, offset },
        });

        return context.json({ products, count: products.length }, HTTP.ResultCodes.RS_2.Ok);
      },
    });

    this.bindRoute({ configs: ProductRoutes.GET_BY_ID }).to({
      handler: async (context) => {
        const { id } = context.req.valid('param');
        const product = await this.productRepository.findOne({
          filter: { where: { id, isActive: true } },
        });

        if (!product) {
          throw getError({ statusCode: HTTP.ResultCodes.RS_4.NotFound, message: 'Product not found' });
        }

        return context.json(product, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

These catalog routes omit `authenticate`, so they are public by default. Filtering by caller-supplied `categoryId` narrows public search results - it never authorizes access to private rows.

### Authenticated cart and order controllers

Every cart and order route requires JWT authentication (`authenticate: { strategies: [Authentication.STRATEGY_JWT] }`) and reads the caller's identity from `context.get(Authentication.CURRENT_USER)`.

> [!WARNING] Authentication alone does not restrict rows
> Setting `authenticate` without `authorize` allows every signed-in user to reach the endpoint. Here, `CartService` and `OrderService` scope every query by `user.userId`; for admin routes (such as updating order status or inventory), add `authorize` as well.

Create `src/controllers/cart/cart.controller.ts`:

```typescript
// src/controllers/cart/cart.controller.ts
import { CartService } from '#src/services/cart.service';
import { z } from '@hono/zod-openapi';
import {
  Authentication,
  BaseRESTController,
  controller,
  type IAuthRouteConfig,
  inject,
  OpenAPIResponse,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const CartSummarySchema = z.object({
  cartId: z.string(),
  subtotal: z.string(),
  itemCount: z.number(),
  items: z.array(
    z.object({
      productId: z.string(),
      name: z.string(),
      price: z.string(),
      quantity: z.number(),
      lineTotal: z.string(),
    }),
  ),
});

const JWT_AUTH = { strategies: [Authentication.STRATEGY_JWT] };

const CartRoutes = {
  GET: {
    method: HTTP.Methods.GET,
    path: '/',
    authenticate: JWT_AUTH,
    responses: OpenAPIResponse.json({
      description: 'Current user cart',
      schema: CartSummarySchema,
    }),
  },
  ADD_ITEM: {
    method: HTTP.Methods.POST,
    path: '/items',
    authenticate: JWT_AUTH,
    request: {
      body: OpenAPIResponse.jsonContent({
        description: 'Product and quantity to add',
        schema: z.object({
          productId: z.string(),
          quantity: z.number().int().positive().default(1),
        }),
      }),
    },
    responses: {
      [HTTP.ResultCodes.RS_2.Created]: OpenAPIResponse.jsonContent({
        description: 'Updated cart',
        schema: CartSummarySchema,
      }),
      ...OpenAPIResponse.errors(),
    },
  },
  REMOVE_ITEM: {
    method: HTTP.Methods.DELETE,
    path: '/items/{productId}',
    authenticate: JWT_AUTH,
    request: {
      params: z.object({ productId: z.string() }),
    },
    responses: {
      [HTTP.ResultCodes.RS_2.NoContent]: { description: 'Item removed' },
      ...OpenAPIResponse.errors(),
    },
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/cart' })
export class CartController extends BaseRESTController {
  constructor(
    @inject({ target: CartService })
    private cartService: CartService,
  ) {
    super({ scope: CartController.name });
  }

  override binding() {
    this.bindRoute({ configs: CartRoutes.GET }).to({
      handler: async (context) => {
        const userId = String(context.get(Authentication.CURRENT_USER).userId);
        const summary = await this.cartService.getCartSummary({ userId });
        return context.json(summary, HTTP.ResultCodes.RS_2.Ok);
      },
    });

    this.bindRoute({ configs: CartRoutes.ADD_ITEM }).to({
      handler: async (context) => {
        const userId = String(context.get(Authentication.CURRENT_USER).userId);
        const { productId, quantity } = context.req.valid('json');
        const summary = await this.cartService.addItem({
          userId,
          productId,
          quantity,
        });
        return context.json(summary, HTTP.ResultCodes.RS_2.Created);
      },
    });

    this.bindRoute({ configs: CartRoutes.REMOVE_ITEM }).to({
      handler: async (context) => {
        const userId = String(context.get(Authentication.CURRENT_USER).userId);
        const { productId } = context.req.valid('param');
        await this.cartService.removeItem({ userId, productId });
        return context.body(null, HTTP.ResultCodes.RS_2.NoContent);
      },
    });
  }
}
```

Create `src/controllers/order/order.controller.ts`:

```typescript
// src/controllers/order/order.controller.ts
import { OrderService } from '#src/services/order.service';
import { z } from '@hono/zod-openapi';
import {
  Authentication,
  BaseRESTController,
  controller,
  type IAuthRouteConfig,
  inject,
  OpenAPIResponse,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const ShippingAddressSchema = z.object({
  name: z.string().min(1),
  line1: z.string().min(1),
  city: z.string().min(1),
  postalCode: z.string().min(1),
  country: z.string().min(2),
});

const OrderResponseSchema = z.object({
  id: z.string(),
  userId: z.string(),
  email: z.string(),
  status: z.string(),
  subtotal: z.string(),
  tax: z.string(),
  shipping: z.string(),
  total: z.string(),
  paymentIntentId: z.string().nullable(),
});

const JWT_AUTH = { strategies: [Authentication.STRATEGY_JWT] };

const OrderRoutes = {
  CREATE: {
    method: HTTP.Methods.POST,
    path: '/',
    authenticate: JWT_AUTH,
    request: {
      body: OpenAPIResponse.jsonContent({
        description: 'Checkout details for the authenticated user cart',
        schema: z.object({
          email: z.string().email(),
          shippingAddress: ShippingAddressSchema,
        }),
      }),
    },
    responses: {
      [HTTP.ResultCodes.RS_2.Created]: OpenAPIResponse.jsonContent({
        description: 'Created order and payment client secret',
        schema: z.object({
          order: OrderResponseSchema,
          clientSecret: z.string(),
        }),
      }),
      ...OpenAPIResponse.errors(),
    },
  },
  CONFIRM: {
    method: HTTP.Methods.POST,
    path: '/{id}/confirm',
    authenticate: JWT_AUTH,
    request: {
      params: z.object({ id: z.string() }),
      body: OpenAPIResponse.jsonContent({
        description: 'Payment intent confirmation',
        schema: z.object({ paymentIntentId: z.string() }),
      }),
    },
    responses: OpenAPIResponse.json({
      description: 'Confirmed order',
      schema: OrderResponseSchema,
    }),
  },
  GET_BY_ID: {
    method: HTTP.Methods.GET,
    path: '/{id}',
    authenticate: JWT_AUTH,
    request: {
      params: z.object({ id: z.string() }),
    },
    responses: OpenAPIResponse.json({
      description: 'Order with items',
      schema: OrderResponseSchema.extend({
        items: z.array(
          z.object({
            id: z.string(),
            productId: z.string(),
            name: z.string(),
            price: z.string(),
            quantity: z.number(),
          }),
        ),
      }),
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/orders' })
export class OrderController extends BaseRESTController {
  constructor(
    @inject({ target: OrderService })
    private orderService: OrderService,
  ) {
    super({ scope: OrderController.name });
  }

  override binding() {
    this.bindRoute({ configs: OrderRoutes.CREATE }).to({
      handler: async (context) => {
        const userId = String(context.get(Authentication.CURRENT_USER).userId);
        const { email, shippingAddress } = context.req.valid('json');
        const result = await this.orderService.createOrder({
          userId,
          email,
          shippingAddress,
        });
        return context.json(result, HTTP.ResultCodes.RS_2.Created);
      },
    });

    this.bindRoute({ configs: OrderRoutes.CONFIRM }).to({
      handler: async (context) => {
        const userId = String(context.get(Authentication.CURRENT_USER).userId);
        const { id } = context.req.valid('param');
        const { paymentIntentId } = context.req.valid('json');
        const order = await this.orderService.confirmPayment({
          userId,
          orderId: id,
          paymentIntentId,
        });
        return context.json(order, HTTP.ResultCodes.RS_2.Ok);
      },
    });

    this.bindRoute({ configs: OrderRoutes.GET_BY_ID }).to({
      handler: async (context) => {
        const userId = String(context.get(Authentication.CURRENT_USER).userId);
        const { id } = context.req.valid('param');
        const order = await this.orderService.getOrderById({
          userId,
          orderId: id,
        });
        return context.json(order, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

## 6. Wire the application

`artifacts: AutoArtifacts` discovers all models, repositories, services, and controllers automatically. Register only your framework components in `preConfigure()`:

```typescript
// src/application.ts
import {
  APIReferenceComponent,
  AuthenticateComponent,
  BaseApplication,
  HealthCheckComponent,
  type IApplicationInfo,
} from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { LoggerFactory } from '@venizia/ignis-helpers';
import { WinstonLogger } from '@venizia/ignis-helpers/winston';

export class EcommerceApp extends BaseApplication {
  getAppInfo(): IApplicationInfo {
    return {
      name: 'ecommerce-api',
      version: '1.0.0',
      description: 'Products, carts, and transactional orders over IGNIS',
    };
  }

  staticConfigure() {}

  preConfigure() {
    this.component(AuthenticateComponent);
    this.component(HealthCheckComponent);
    this.component(APIReferenceComponent);
  }

  postConfigure() {}

  setupMiddlewares() {}
}

LoggerFactory.use({ provider: WinstonLogger });

export const application = new EcommerceApp({
  scope: 'EcommerceApp',
  config: {
    path: { base: '/api', isStrict: true },
    artifacts: AutoArtifacts,
  },
});
```

Bind your JWT strategy options before `this.component(AuthenticateComponent)` as shown in [Authentication](/extensions/components/authentication/), create `src/index.ts` from [Complete Installation](./complete-installation#create-entry-point), push the schema with `bun run db:push`, and start the server with `bun run server:dev`.

## Next steps

- [Transactions](../core-concepts/persistent/transactions) - isolation levels, row locks, and nested transactions
- [Authorization](/extensions/components/authorization/) - add role-based permissions for catalog admin routes
- [Numeric Helper](/extensions/helpers/numeric/) - exact decimals, rounding modes, and allocation
