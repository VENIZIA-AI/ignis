---
title: Building a Real-Time Chat Application
description: Build a multi-instance Socket.IO chat backend with authenticated sockets, room membership checks, direct messages, and REST history.
difficulty: intermediate
---

# Building a Real-Time Chat Application

How do you broadcast chat messages across multiple server replicas without letting a client impersonate another user or sneak into a private room? Picture each Socket.IO connection like a badge-checked phone line: the server verifies who picked up the handset once during connect, remembers that `userId` in the socket's handlers, and never trusts a `userId` sent inside a message payload.

This tutorial builds on [Building a CRUD API](./building-a-crud-api) and requires a running PostgreSQL database, a Redis server (for Socket.IO pub/sub scaling), and [JWT authentication](/extensions/components/authentication/) for the REST history endpoints.

## 1. Install Socket.IO and Redis peers

`SocketIOComponent` runs on Bun (`>=1.5`) and requires these optional peer packages:

```bash
bun add @socket.io/bun-engine socket.io @socket.io/redis-adapter @socket.io/redis-emitter ioredis
```

Install `socket.io-client` only if your process also connects outbound with `SocketIOClientHelper`.

## 2. Define the models and repositories

Reuse `PostgresDataSource` from [Building a CRUD API](./building-a-crud-api#_3-configure-the-datasource). Create `src/models/chat.models.ts` (or split one model per file):

```typescript
// src/models/chat.models.ts
import { model } from '@venizia/ignis';
import {
  many,
  ModelFactory,
  one,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TEntityObject,
} from '@venizia/ignis-connectors/postgres';
import { boolean, pgTable, text, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  username: varchar('username', { length: 50 }).unique().notNull(),
  displayName: varchar('display_name', { length: 100 }),
  isOnline: boolean('is_online').default(false).notNull(),
  lastSeenAt: timestamp('last_seen_at'),
});

export const roomTable = pgTable('Room', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  name: varchar('name', { length: 100 }).notNull(),
  description: text('description'),
  isPrivate: boolean('is_private').default(false).notNull(),
  createdBy: text('created_by').notNull(),
});

export const roomMemberTable = pgTable(
  'RoomMember',
  {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    roomId: text('room_id').notNull(),
    userId: text('user_id').notNull(),
    role: varchar('role', { length: 20 }).default('member').notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => {
    return [uniqueIndex('room_member_room_user_idx').on(table.roomId, table.userId)];
  },
);

export const messageTable = pgTable('Message', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  roomId: text('room_id').notNull(),
  senderId: text('sender_id').notNull(),
  content: text('content').notNull(),
  editedAt: timestamp('edited_at'),
  deletedAt: timestamp('deleted_at'),
});

export const directMessageTable = pgTable('DirectMessage', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  senderId: text('sender_id').notNull(),
  receiverId: text('receiver_id').notNull(),
  content: text('content').notNull(),
  readAt: timestamp('read_at'),
  deletedAt: timestamp('deleted_at'),
});

@model()
export class User extends ModelFactory.defineEntity({ table: userTable }) {}

@model()
export class Room extends ModelFactory.defineEntity({
  table: roomTable,
  relations: () => {
    return {
      creator: one(userTable, {
        fields: [roomTable.createdBy],
        references: [userTable.id],
      }),
      members: many(roomMemberTable, { relationName: 'room' }),
    };
  },
}) {}

@model()
export class RoomMember extends ModelFactory.defineEntity({
  table: roomMemberTable,
  relations: () => {
    return {
      room: one(roomTable, {
        fields: [roomMemberTable.roomId],
        references: [roomTable.id],
      }),
      user: one(userTable, {
        fields: [roomMemberTable.userId],
        references: [userTable.id],
      }),
    };
  },
}) {}

@model()
export class Message extends ModelFactory.defineEntity({
  table: messageTable,
  relations: () => {
    return {
      room: one(roomTable, {
        fields: [messageTable.roomId],
        references: [roomTable.id],
      }),
      sender: one(userTable, {
        fields: [messageTable.senderId],
        references: [userTable.id],
      }),
    };
  },
}) {}

@model()
export class DirectMessage extends ModelFactory.defineEntity({
  table: directMessageTable,
  relations: () => {
    return {
      sender: one(userTable, {
        fields: [directMessageTable.senderId],
        references: [userTable.id],
      }),
      receiver: one(userTable, {
        fields: [directMessageTable.receiverId],
        references: [userTable.id],
      }),
    };
  },
}) {}

export type TUser = TEntityObject<typeof User>;
export type TRoom = TEntityObject<typeof Room>;
export type TRoomMember = TEntityObject<typeof RoomMember>;
export type TMessage = TEntityObject<typeof Message>;
export type TDirectMessage = TEntityObject<typeof DirectMessage>;
```

Create `src/repositories/chat.repositories.ts` with one thin, constructor-free repository per table:

```typescript
// src/repositories/chat.repositories.ts
import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import {
  DirectMessage,
  type directMessageTable,
  Message,
  type messageTable,
  Room,
  RoomMember,
  type roomMemberTable,
  type roomTable,
  User,
  type userTable,
} from '#src/models/chat.models';
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends DefaultCRUDRepository<typeof userTable> {}

@repository({ model: Room, dataSource: PostgresDataSource })
export class RoomRepository extends DefaultCRUDRepository<typeof roomTable> {}

@repository({ model: RoomMember, dataSource: PostgresDataSource })
export class RoomMemberRepository extends DefaultCRUDRepository<typeof roomMemberTable> {}

@repository({ model: Message, dataSource: PostgresDataSource })
export class MessageRepository extends DefaultCRUDRepository<typeof messageTable> {}

@repository({ model: DirectMessage, dataSource: PostgresDataSource })
export class DirectMessageRepository extends DefaultCRUDRepository<typeof directMessageTable> {}
```

## 3. Build the chat service

`ChatService` resolves `SocketIOServerHelper` lazily through a getter because `SocketIOComponent` binds `SOCKET_IO_INSTANCE` in a post-start hook after DI constructs services.

> [!WARNING] Never trust a client-supplied userId in socket events
> Every socket event handler below uses the `userId` resolved from the authenticated handshake at connect time. Accepting `userId` from `message:send`, `message:edit`, `message:delete`, `room:join`, or `dm:send` lets any client impersonate another user or tamper with their messages.

> [!WARNING] Parse every socket payload before it reaches a repository
> An id is used as a filter value, so an object is read as an operator: `updateById({ id: { inq: [mine, yours] } })` updates both rows. A client that sends `{ messageId: { inq: [...] } }` to an unparsed handler can change another user's message. `z.string()` refuses it.

Create `src/services/chat.service.ts`:

```typescript
// src/services/chat.service.ts
import type { TMessage } from '#src/models/chat.models';
import {
  DirectMessageRepository,
  MessageRepository,
  RoomMemberRepository,
  RoomRepository,
  UserRepository,
} from '#src/repositories/chat.repositories';
import { z } from '@hono/zod-openapi';
import { BaseApplication, BaseService, CoreBindings, inject, service } from '@venizia/ignis';
import type { TWhere } from '@venizia/ignis-filter';
import { Execution, getError, HTTP, Parser } from '@venizia/ignis-helpers';
import type { SocketIOServerHelper } from '@venizia/ignis-helpers/socket-io';
import { SocketIOBindingKeys } from '@venizia/ignis/socket-io';
import type { Socket } from 'socket.io';

const MAX_ROOMS_PER_USER = 200;
const DEFAULT_PAGE_LIMIT = 50;
const TYPING_TIMEOUT_MS = 3000;

// Socket payloads are untrusted JSON. A type annotation checks nothing at runtime, so parse each one.
const ContentSchema = z.string().min(1).max(4000);
const RoomPayloadSchema = z.object({ roomId: z.string().min(1) });
const SendPayloadSchema = RoomPayloadSchema.extend({ content: ContentSchema });
const MessagePayloadSchema = z.object({ messageId: z.string().min(1) });
const EditPayloadSchema = MessagePayloadSchema.extend({ content: ContentSchema });
const DirectPayloadSchema = z.object({ receiverId: z.string().min(1), content: ContentSchema });

@service()
export class ChatService extends BaseService {
  private _socketIOHelper: SocketIOServerHelper | null = null;
  // In-process timers: each replica holds auto-stop timers only for sockets connected to it.
  // socketIOHelper.send() still broadcasts the resulting typing:update across all replicas via Redis.
  private typingTimeouts = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE })
    private application: BaseApplication,
    @inject({ target: MessageRepository })
    private messageRepository: MessageRepository,
    @inject({ target: DirectMessageRepository })
    private directMessageRepository: DirectMessageRepository,
    @inject({ target: RoomRepository })
    private roomRepository: RoomRepository,
    @inject({ target: RoomMemberRepository })
    private roomMemberRepository: RoomMemberRepository,
    @inject({ target: UserRepository })
    private userRepository: UserRepository,
  ) {
    super({ scope: ChatService.name });
  }

  private get socketIOHelper(): SocketIOServerHelper {
    this._socketIOHelper ??=
      this.application.get({
        key: SocketIOBindingKeys.SOCKET_IO_INSTANCE,
        isOptional: true,
      }) ?? null;

    if (!this._socketIOHelper) {
      throw getError({
        message: '[ChatService] SocketIO is not initialized yet. Start the server first.',
      });
    }

    return this._socketIOHelper;
  }

  async registerClientHandlers(opts: { socket: Socket; userId: string }): Promise<void> {
    const logger = this.logger.for(this.registerClientHandlers.name);
    const { socket, userId } = opts;
    const socketId = socket.id;

    // Attach listeners synchronously before awaiting presence updates so early client emits are not dropped.
    socket.on('room:join', async (payload: unknown) => {
      try {
        const data = RoomPayloadSchema.parse(payload);
        // Check existence and membership BEFORE joining the Socket.IO room.
        await this.joinRoom({ roomId: data.roomId, userId });
        await socket.join(`room:${data.roomId}`);

        this.socketIOHelper.send({
          destination: `room:${data.roomId}`,
          payload: {
            topic: 'room:user-joined',
            data: { roomId: data.roomId, userId },
          },
        });
      } catch (error) {
        this.emitSocketError({ socketId, code: 'chat.rooms.room.join.failed', error });
      }
    });

    socket.on('room:leave', async (payload: unknown) => {
      try {
        const data = RoomPayloadSchema.parse(payload);
        const isMember = await this.isRoomMember({ roomId: data.roomId, userId });

        if (!isMember) {
          return;
        }

        // Leaves the Socket.IO room only; keeps the RoomMember row so the user keeps history access.
        await socket.leave(`room:${data.roomId}`);
        this.clearTyping({ socketId, userId, roomId: data.roomId });

        this.socketIOHelper.send({
          destination: `room:${data.roomId}`,
          payload: {
            topic: 'room:user-left',
            data: { roomId: data.roomId, userId },
          },
        });
      } catch (error) {
        this.emitSocketError({ socketId, code: 'chat.rooms.room.leave.failed', error });
      }
    });

    socket.on('message:send', async (payload: unknown) => {
      try {
        const data = SendPayloadSchema.parse(payload);
        const message = await this.sendMessage({
          roomId: data.roomId,
          senderId: userId,
          content: data.content,
        });

        this.socketIOHelper.send({
          destination: `room:${data.roomId}`,
          payload: { topic: 'message:new', data: message },
        });
        this.clearTyping({ socketId, userId, roomId: data.roomId });
      } catch (error) {
        this.emitSocketError({ socketId, code: 'chat.messages.message.send.failed', error });
      }
    });

    socket.on('message:edit', async (payload: unknown) => {
      try {
        const data = EditPayloadSchema.parse(payload);
        const updated = await this.editMessage({
          messageId: data.messageId,
          userId,
          content: data.content,
        });

        this.socketIOHelper.send({
          destination: `room:${updated.roomId}`,
          payload: { topic: 'message:edited', data: updated },
        });
      } catch (error) {
        this.emitSocketError({ socketId, code: 'chat.messages.message.edit.failed', error });
      }
    });

    socket.on('message:delete', async (payload: unknown) => {
      try {
        const data = MessagePayloadSchema.parse(payload);
        const deleted = await this.deleteMessage({
          messageId: data.messageId,
          userId,
        });

        this.socketIOHelper.send({
          destination: `room:${deleted.roomId}`,
          payload: {
            topic: 'message:deleted',
            data: { messageId: deleted.id, roomId: deleted.roomId },
          },
        });
      } catch (error) {
        this.emitSocketError({ socketId, code: 'chat.messages.message.delete.failed', error });
      }
    });

    socket.on('dm:send', async (payload: unknown) => {
      try {
        const data = DirectPayloadSchema.parse(payload);
        const message = await this.sendDirectMessage({
          senderId: userId,
          receiverId: data.receiverId,
          content: data.content,
        });

        // Deliver to every socket the receiver and sender joined to their user room.
        this.socketIOHelper.send({
          destination: `user:${data.receiverId}`,
          payload: { topic: 'dm:new', data: message },
        });

        if (data.receiverId !== userId) {
          this.socketIOHelper.send({
            destination: `user:${userId}`,
            payload: { topic: 'dm:new', data: message },
          });
        }
      } catch (error) {
        this.emitSocketError({ socketId, code: 'chat.dm.message.send.failed', error });
      }
    });

    socket.on('typing:start', async (payload: unknown) => {
      try {
        const data = RoomPayloadSchema.parse(payload);
        if (!(await this.isRoomMember({ roomId: data.roomId, userId }))) {
          return;
        }

        this.handleTyping({ socketId, userId, roomId: data.roomId, isTyping: true });
      } catch (error) {
        logger.error('typing:start failed | userId: %s | error: %s', userId, error);
      }
    });

    socket.on('typing:stop', async (payload: unknown) => {
      try {
        const data = RoomPayloadSchema.parse(payload);
        if (!(await this.isRoomMember({ roomId: data.roomId, userId }))) {
          return;
        }

        this.handleTyping({ socketId, userId, roomId: data.roomId, isTyping: false });
      } catch (error) {
        logger.error('typing:stop failed | userId: %s | error: %s', userId, error);
      }
    });

    socket.on('disconnect', () => {
      this.clearAllTypingForSocket({ socketId });
      // For users with multiple tabs or across replicas, track active socket counts in Redis
      // before marking the user offline.
      Execution.fireAndForget({
        logger: this.logger,
        scope: 'disconnect',
        execution: this.setOffline({ userId }).then(() => {
          this.broadcastPresence({ userId, status: 'offline' });
        }),
      });
    });

    // Set online after listeners are attached so early client emits are never lost.
    await this.setOnline({ userId });
    this.broadcastPresence({ userId, status: 'online' });

    logger.info('Chat handlers registered | socketId: %s | userId: %s', socketId, userId);
  }

  async isRoomMember(opts: { roomId: string; userId: string }): Promise<boolean> {
    const member = await this.roomMemberRepository.findOne({
      filter: { where: { roomId: opts.roomId, userId: opts.userId } },
    });

    return member !== null;
  }

  async createRoom(opts: {
    name: string;
    description?: string;
    isPrivate?: boolean;
    createdBy: string;
  }) {
    return this.roomRepository.runInTransaction({
      execute: async ({ transaction }) => {
        const { data: room } = await this.roomRepository.create({
          data: {
            name: opts.name,
            description: opts.description,
            isPrivate: opts.isPrivate ?? false,
            createdBy: opts.createdBy,
          },
          options: { transaction },
        });

        await this.roomMemberRepository.create({
          data: { roomId: room.id, userId: opts.createdBy, role: 'admin' },
          options: { transaction },
        });

        return room;
      },
    });
  }

  async joinRoom(opts: { roomId: string; userId: string }) {
    const room = await this.roomRepository.findById({ id: opts.roomId });

    if (!room) {
      throw getError({ statusCode: HTTP.ResultCodes.RS_4.NotFound, message: 'Room not found' });
    }

    const alreadyMember = await this.isRoomMember({ roomId: opts.roomId, userId: opts.userId });

    if (room.isPrivate && !alreadyMember) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Forbidden,
        message: 'Cannot join private room without an invitation',
      });
    }

    if (!alreadyMember) {
      // Concurrent joins for the same (roomId, userId) are guarded by room_member_room_user_idx.
      await this.roomMemberRepository.create({
        data: { roomId: opts.roomId, userId: opts.userId, role: 'member' },
      });
    }

    return room;
  }

  async getUserRooms(opts: { userId: string }) {
    const memberships = await this.roomMemberRepository.find({
      filter: { where: { userId: opts.userId }, limit: MAX_ROOMS_PER_USER },
    });

    if (memberships.length === 0) {
      return [];
    }

    const roomIds = memberships.map((membership) => {
      return membership.roomId;
    });

    return this.roomRepository.find({
      filter: { where: { id: { inq: roomIds } }, limit: roomIds.length },
    });
  }

  async sendMessage(opts: { roomId: string; senderId: string; content: string }) {
    const isMember = await this.isRoomMember({ roomId: opts.roomId, userId: opts.senderId });

    if (!isMember) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Forbidden,
        message: 'Not a member of this room',
      });
    }

    const { data: message } = await this.messageRepository.create({
      data: {
        roomId: opts.roomId,
        senderId: opts.senderId,
        content: opts.content,
      },
    });

    const sender = await this.userRepository.findById({ id: opts.senderId });

    return {
      ...message,
      sender: sender
        ? { id: sender.id, username: sender.username, displayName: sender.displayName }
        : null,
    };
  }

  async editMessage(opts: { messageId: string; userId: string; content: string }) {
    const message = await this.messageRepository.findById({ id: opts.messageId });

    if (!message || message.deletedAt !== null) {
      throw getError({ statusCode: HTTP.ResultCodes.RS_4.NotFound, message: 'Message not found' });
    }

    if (message.senderId !== opts.userId) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Forbidden,
        message: 'Cannot edit another user message',
      });
    }

    const { data } = await this.messageRepository.updateById({
      id: opts.messageId,
      data: { content: opts.content, editedAt: new Date() },
    });

    return data;
  }

  async deleteMessage(opts: { messageId: string; userId: string }) {
    const message = await this.messageRepository.findById({ id: opts.messageId });

    if (!message || message.deletedAt !== null) {
      throw getError({ statusCode: HTTP.ResultCodes.RS_4.NotFound, message: 'Message not found' });
    }

    if (message.senderId !== opts.userId) {
      const member = await this.roomMemberRepository.findOne({
        filter: { where: { roomId: message.roomId, userId: opts.userId } },
      });

      if (!member || member.role !== 'admin') {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_4.Forbidden,
          message: 'Cannot delete this message',
        });
      }
    }

    const { data } = await this.messageRepository.updateById({
      id: opts.messageId,
      data: { deletedAt: new Date() },
    });

    return data;
  }

  async getMessages(opts: { roomId: string; userId: string; limit?: number; before?: string }) {
    const isMember = await this.isRoomMember({ roomId: opts.roomId, userId: opts.userId });

    if (!isMember) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Forbidden,
        message: 'Not a member of this room',
      });
    }

    const where: TWhere<TMessage> = { roomId: opts.roomId, deletedAt: null };

    if (opts.before) {
      const cursor = await this.messageRepository.findById({ id: opts.before });

      if (cursor) {
        where.createdAt = { lt: cursor.createdAt };
      }
    }

    return this.messageRepository.find({
      filter: { where, order: ['createdAt DESC'], limit: opts.limit ?? DEFAULT_PAGE_LIMIT },
    });
  }

  async sendDirectMessage(opts: { senderId: string; receiverId: string; content: string }) {
    const { data } = await this.directMessageRepository.create({ data: opts });
    return data;
  }

  async getDirectMessages(opts: { userId1: string; userId2: string; limit?: number }) {
    return this.directMessageRepository.find({
      filter: {
        where: {
          deletedAt: null,
          or: [
            { senderId: opts.userId1, receiverId: opts.userId2 },
            { senderId: opts.userId2, receiverId: opts.userId1 },
          ],
        },
        order: ['createdAt DESC'],
        limit: opts.limit ?? DEFAULT_PAGE_LIMIT,
      },
    });
  }

  private async setOnline(opts: { userId: string }): Promise<void> {
    await this.userRepository.updateById({
      id: opts.userId,
      data: { isOnline: true, lastSeenAt: new Date() },
    });
  }

  private async setOffline(opts: { userId: string }): Promise<void> {
    await this.userRepository.updateById({
      id: opts.userId,
      data: { isOnline: false, lastSeenAt: new Date() },
    });
  }

  private handleTyping(opts: {
    socketId: string;
    userId: string;
    roomId: string;
    isTyping: boolean;
  }): void {
    const key = `${opts.socketId}:${opts.roomId}`;
    const existing = this.typingTimeouts.get(key);

    if (existing) {
      clearTimeout(existing);
      this.typingTimeouts.delete(key);
    }

    this.socketIOHelper.send({
      destination: `room:${opts.roomId}`,
      payload: {
        topic: 'typing:update',
        data: { roomId: opts.roomId, userId: opts.userId, isTyping: opts.isTyping },
      },
    });

    if (opts.isTyping) {
      const timeout = setTimeout(() => {
        this.socketIOHelper.send({
          destination: `room:${opts.roomId}`,
          payload: {
            topic: 'typing:update',
            data: { roomId: opts.roomId, userId: opts.userId, isTyping: false },
          },
        });
        this.typingTimeouts.delete(key);
      }, TYPING_TIMEOUT_MS);

      this.typingTimeouts.set(key, timeout);
    }
  }

  private clearTyping(opts: { socketId: string; userId: string; roomId: string }): void {
    const key = `${opts.socketId}:${opts.roomId}`;
    const existing = this.typingTimeouts.get(key);

    if (!existing) {
      return;
    }

    clearTimeout(existing);
    this.typingTimeouts.delete(key);

    this.socketIOHelper.send({
      destination: `room:${opts.roomId}`,
      payload: {
        topic: 'typing:update',
        data: { roomId: opts.roomId, userId: opts.userId, isTyping: false },
      },
    });
  }

  private clearAllTypingForSocket(opts: { socketId: string }): void {
    const prefix = `${opts.socketId}:`;

    for (const [key, timeout] of this.typingTimeouts.entries()) {
      if (key.startsWith(prefix)) {
        clearTimeout(timeout);
        this.typingTimeouts.delete(key);
      }
    }
  }

  private broadcastPresence(opts: { userId: string; status: 'online' | 'offline' }): void {
    this.socketIOHelper.send({
      payload: {
        topic: 'presence:changed',
        data: { userId: opts.userId, status: opts.status, lastSeenAt: new Date().toISOString() },
      },
    });
  }

  private emitSocketError(opts: { socketId: string; code: string; error: unknown }): void {
    this.socketIOHelper.send({
      destination: opts.socketId,
      payload: {
        topic: 'error',
        data: { code: opts.code, message: Parser.toError({ error: opts.error }).message },
      },
    });
  }
}
```

## 4. Wire `SocketIOComponent` and room validation

Bind Redis, `AUTHENTICATE_HANDLER`, `VALIDATE_ROOM_HANDLER`, `CLIENT_CONNECTED_HANDLER`, and `SERVER_OPTIONS` in `preConfigure()`, then register `SocketIOComponent`.

- **Keep `autoConnect: false`** on `RedisSingleHelper` so `SocketIOServerHelper` connects its 3 duplicated clients (adapter pub, adapter sub, emitter) together on `configure()`.
- **Close your parent Redis helper on `stop()`** with `registerPostStopHook`; `SocketIOComponent` shuts down its server helper and the 3 duplicated Redis clients automatically.
- **Restrict CORS in production:** omitting `SERVER_OPTIONS` leaves `cors.origin: '*'`.
- **Refuse `user:` rooms in `VALIDATE_ROOM_HANDLER`:** `SocketIOServerHelper` also accepts the built-in `join` event (`client.joinRooms(...)`). Blocking `user:*` and checking room membership there ensures a client cannot subscribe to another user's direct messages or private rooms through either `join` or `room:join`.

Create `src/application.ts`:

```typescript
// src/application.ts
import { ChatService } from '#src/services/chat.service';
import {
  AuthenticateComponent,
  BaseApplication,
  BindingKey,
  BindingNamespaces,
  type IApplicationInfo,
} from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { AppEnvs, LoggerFactory, Parser, RedisSingleHelper } from '@venizia/ignis-helpers';
import type {
  TSocketIOAuthenticateFn,
  TSocketIOClientConnectedFn,
  TSocketIOValidateRoomFn,
} from '@venizia/ignis-helpers/socket-io';
import { WinstonLogger } from '@venizia/ignis-helpers/winston';
import { SocketIOBindingKeys, SocketIOComponent } from '@venizia/ignis/socket-io';

// Replace with your real JWT verification or current database session lookup.
// A placeholder that returns a fixed user or `true` protects nothing.
declare function findSessionUser(opts: { token?: string }): Promise<{ id: string } | null>;

const extractToken = (opts: {
  authorization?: string;
  auth?: Record<string, unknown>;
}): string | undefined => {
  if (opts.authorization?.startsWith('Bearer ')) {
    return opts.authorization.slice('Bearer '.length);
  }

  return typeof opts.auth?.token === 'string' ? opts.auth.token : undefined;
};

export class ChatApp extends BaseApplication {
  private redisHelper?: RedisSingleHelper;

  getAppInfo(): IApplicationInfo {
    return {
      name: 'chat-api',
      version: '1.0.0',
      description: 'Rooms, direct messages, and presence over Socket.IO',
    };
  }

  staticConfigure() {}

  preConfigure() {
    this.component(AuthenticateComponent);
    this.setupSocketIO();
  }

  postConfigure() {}

  setupMiddlewares() {}

  private setupSocketIO(): void {
    this.redisHelper = new RedisSingleHelper({
      name: 'chat-redis',
      host: AppEnvs.get('APP_ENV_REDIS_HOST', { defaultValue: 'localhost' }),
      port: AppEnvs.get('APP_ENV_REDIS_PORT', {
        transform: (raw) => {
          return Parser.toNumber({ input: raw });
        },
        defaultValue: 6379,
      }),
      password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
      autoConnect: false,
    });

    this.bind({ key: SocketIOBindingKeys.REDIS_CONNECTION }).toValue(this.redisHelper);

    this.bind({ key: SocketIOBindingKeys.SERVER_OPTIONS }).toValue({
      identifier: 'chat-socket-server',
      path: '/io',
      cors: {
        origin: AppEnvs.getRequired('APP_ENV_CORS_ORIGIN'),
        methods: ['GET', 'POST'],
        credentials: true,
      },
    });

    const authenticateFn: TSocketIOAuthenticateFn = async (handshake) => {
      const token = extractToken({
        authorization: handshake.headers.authorization,
        auth: handshake.auth,
      });
      const user = await findSessionUser({ token });
      return user !== null;
    };
    this.bind({ key: SocketIOBindingKeys.AUTHENTICATE_HANDLER }).toValue(authenticateFn);

    const validateRoomFn: TSocketIOValidateRoomFn = async ({ socket, rooms }) => {
      const token = extractToken({
        authorization: socket.handshake.headers.authorization,
        auth: socket.handshake.auth,
      });
      const user = await findSessionUser({ token });

      if (!user) {
        return [];
      }

      const chatService = this.get({
        key: BindingKey.build<ChatService>({
          namespace: BindingNamespaces.SERVICE,
          key: ChatService.name,
        }),
      });

      const allowed: string[] = [];

      for (const room of rooms) {
        // Never allow clients to request another user's private DM room.
        if (room.startsWith('user:') || !room.startsWith('room:')) {
          continue;
        }

        const roomId = room.slice('room:'.length);

        if (await chatService.isRoomMember({ roomId, userId: user.id })) {
          allowed.push(room);
        }
      }

      return allowed;
    };
    this.bind({ key: SocketIOBindingKeys.VALIDATE_ROOM_HANDLER }).toValue(validateRoomFn);

    const clientConnectedFn: TSocketIOClientConnectedFn = async ({ socket }) => {
      const token = extractToken({
        authorization: socket.handshake.headers.authorization,
        auth: socket.handshake.auth,
      });
      const user = await findSessionUser({ token });

      if (!user) {
        socket.disconnect(true);
        return;
      }

      // Join the user's private room for direct messages, then attach event handlers
      // closed over the server-verified user.id.
      await socket.join(`user:${user.id}`);

      const chatService = this.get({
        key: BindingKey.build<ChatService>({
          namespace: BindingNamespaces.SERVICE,
          key: ChatService.name,
        }),
      });

      await chatService.registerClientHandlers({ socket, userId: user.id });
    };
    this.bind({ key: SocketIOBindingKeys.CLIENT_CONNECTED_HANDLER }).toValue(clientConnectedFn);

    this.component(SocketIOComponent);

    this.registerPostStopHook({
      identifier: 'chat-redis-disconnect',
      hook: async () => {
        await this.redisHelper?.disconnect();
      },
    });
  }
}

LoggerFactory.use({ provider: WinstonLogger });

export const application = new ChatApp({
  scope: 'ChatApp',
  config: {
    path: { base: '/api', isStrict: true },
    artifacts: AutoArtifacts,
  },
});
```

### Authentication and message flow

```mermaid
sequenceDiagram
  participant Client as "Client"
  participant Server as "SocketIOServerHelper"
  participant Chat as "ChatService"
  participant Redis as "Redis Pub/Sub"

  Client->>Server: "connect + emit authenticate"
  Server->>Server: "authenticateFn(handshake) -> findSessionUser"
  Server->>Client: "emit authenticated"
  Server->>Chat: "clientConnectedFn -> join user:<id> + registerClientHandlers"
  Client->>Chat: "emit room:join { roomId }"
  Chat->>Chat: "verify room + membership, then socket.join(room:<id>)"
  Client->>Chat: "emit message:send { roomId, content }"
  Chat->>Redis: "socketIOHelper.send -> room:<id> message:new"
  Redis-->>Client: "deliver message:new across all replicas"
```

## 5. REST API for rooms and history

Every REST endpoint requires JWT authentication and reads the caller's identity from `Authentication.CURRENT_USER`.

> [!WARNING] Authentication alone does not authorize
> All four routes below set `authenticate: JWT_AUTH` without `authorize`, so any signed-in user can reach every endpoint. Caller-supplied `roomId` and `peerUserId` never authorize access - only the server-side `isRoomMember` check and `userId` filter enforce ownership.

Create `src/controllers/chat/chat.controller.ts`:

```typescript
// src/controllers/chat/chat.controller.ts
import { ChatService } from '#src/services/chat.service';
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

const RoomSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  isPrivate: z.boolean(),
  createdBy: z.string(),
});

const MessageSchema = z.object({
  id: z.string(),
  roomId: z.string(),
  senderId: z.string(),
  content: z.string(),
  editedAt: z.string().nullable(),
  createdAt: z.string(),
});

const DirectMessageSchema = z.object({
  id: z.string(),
  senderId: z.string(),
  receiverId: z.string(),
  content: z.string(),
  createdAt: z.string(),
});

const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().optional(),
});

const JWT_AUTH = { strategies: [Authentication.STRATEGY_JWT] };

const ChatRoutes = {
  GET_ROOMS: {
    method: HTTP.Methods.GET,
    path: '/rooms',
    authenticate: JWT_AUTH,
    responses: OpenAPIResponse.json({
      description: 'Rooms the authenticated user belongs to',
      schema: z.array(RoomSchema),
    }),
  },
  CREATE_ROOM: {
    method: HTTP.Methods.POST,
    path: '/rooms',
    authenticate: JWT_AUTH,
    request: {
      body: OpenAPIResponse.jsonContent({
        description: 'New room details',
        schema: z.object({
          name: z.string().min(1).max(100),
          description: z.string().optional(),
          isPrivate: z.boolean().default(false),
        }),
      }),
    },
    responses: {
      [HTTP.ResultCodes.RS_2.Created]: OpenAPIResponse.jsonContent({
        description: 'Created room',
        schema: RoomSchema,
      }),
      ...OpenAPIResponse.errors(),
    },
  },
  GET_MESSAGES: {
    method: HTTP.Methods.GET,
    path: '/rooms/{roomId}/messages',
    authenticate: JWT_AUTH,
    request: {
      params: z.object({ roomId: z.string() }),
      query: PaginationQuerySchema,
    },
    responses: OpenAPIResponse.json({
      description: 'Room messages (requires membership)',
      schema: z.array(MessageSchema),
    }),
  },
  GET_DIRECT_MESSAGES: {
    method: HTTP.Methods.GET,
    path: '/dm/{peerUserId}',
    authenticate: JWT_AUTH,
    request: {
      params: z.object({ peerUserId: z.string() }),
      query: z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) }),
    },
    responses: OpenAPIResponse.json({
      description: 'Direct messages with peerUserId',
      schema: z.array(DirectMessageSchema),
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/chat' })
export class ChatController extends BaseRESTController {
  constructor(
    @inject({ target: ChatService })
    private chatService: ChatService,
  ) {
    super({ scope: ChatController.name });
  }

  override binding() {
    this.bindRoute({ configs: ChatRoutes.GET_ROOMS }).to({
      handler: async (context) => {
        const userId = String(context.get(Authentication.CURRENT_USER).userId);
        const rooms = await this.chatService.getUserRooms({ userId });
        return context.json(rooms, HTTP.ResultCodes.RS_2.Ok);
      },
    });

    this.bindRoute({ configs: ChatRoutes.CREATE_ROOM }).to({
      handler: async (context) => {
        const userId = String(context.get(Authentication.CURRENT_USER).userId);
        const body = context.req.valid('json');
        const room = await this.chatService.createRoom({ ...body, createdBy: userId });
        return context.json(room, HTTP.ResultCodes.RS_2.Created);
      },
    });

    this.bindRoute({ configs: ChatRoutes.GET_MESSAGES }).to({
      handler: async (context) => {
        const userId = String(context.get(Authentication.CURRENT_USER).userId);
        const { roomId } = context.req.valid('param');
        const { limit, before } = context.req.valid('query');
        const messages = await this.chatService.getMessages({
          roomId,
          userId,
          limit,
          before,
        });
        return context.json(messages, HTTP.ResultCodes.RS_2.Ok);
      },
    });

    this.bindRoute({ configs: ChatRoutes.GET_DIRECT_MESSAGES }).to({
      handler: async (context) => {
        const userId = String(context.get(Authentication.CURRENT_USER).userId);
        const { peerUserId } = context.req.valid('param');
        const { limit } = context.req.valid('query');
        const messages = await this.chatService.getDirectMessages({
          userId1: userId,
          userId2: peerUserId,
          limit,
        });
        return context.json(messages, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

## 6. Connect a client

Clients follow `SocketIOServerHelper`'s handshake: **connect -> emit `authenticate` -> wait for `authenticated`**. Notice the client never sends `userId` in any payload - the server derives it from the token:

```typescript
import { AppEnvs } from '@venizia/ignis-helpers';
import { SocketIOClientHelper } from '@venizia/ignis-helpers/socket-io';

const client = new SocketIOClientHelper({
  identifier: 'chat-client',
  host: AppEnvs.get('APP_ENV_CHAT_URL', { defaultValue: 'http://localhost:3000' }),
  options: {
    path: '/io',
    extraHeaders: {
      Authorization: `Bearer ${AppEnvs.getRequired('APP_ENV_CHAT_TOKEN')}`,
    },
  },
  onConnected: () => {
    client.authenticate();
  },
  onAuthenticated: () => {
    client.subscribe({
      event: 'message:new',
      handler: (message) => {
        console.log('New message:', message);
      },
    });

    // Wait for room:user-joined before the first message:send, so it cannot race room:join.
    // The event also fires when other users join, so greet only once.
    let hasGreeted = false;
    client.subscribe({
      event: 'room:user-joined',
      handler: (payload: { roomId: string }) => {
        if (hasGreeted) {
          return;
        }

        hasGreeted = true;
        client.emit({
          topic: 'message:send',
          data: { roomId: payload.roomId, content: 'Hello everyone!' },
        });
      },
    });

    // Joins via ChatService's room:join handler (checks membership and creates RoomMember for public rooms)
    client.emit({ topic: 'room:join', data: { roomId: 'room-uuid' } });
  },
});
```

Call `client.shutdown()` when your process exits so the socket closes cleanly. For browser bundles, import `SocketIOClientHelper` from `@venizia/ignis-helpers/socket-io/client` and pass `module: { io }`.

## 7. Run across multiple replicas

Redis pub/sub is wired automatically by `SocketIOComponent`. Start multiple instances on different ports pointing at the same Redis server - `socketIOHelper.send()` routes through the Redis emitter so clients on one instance receive messages sent on another:

```bash
APP_ENV_SERVER_PORT=3001 bun run server:dev
APP_ENV_SERVER_PORT=3002 bun run server:dev
```

## See also

- [Socket.IO Component](/extensions/components/socket-io/) - bindings, options, and error reference
- [Socket.IO Helper](/extensions/helpers/socket-io/) - `SocketIOServerHelper` and `SocketIOClientHelper` API
- [Authentication](/extensions/components/authentication/) - JWT setup for REST history routes
