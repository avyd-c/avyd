/*
 * The assistant is the owner's tool: every route is owner/admin-only and every
 * handler resolves the tenant as `ownerId || userId`, so an employee's token
 * writes against the business owner and never against its own id.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import {
  DataResult,
  MessageResult,
  PaginatedResult,
} from 'src/common/response/result';
import { ResponseFactory } from 'src/common/response/response.factory';
import { AssistantController } from './assistant.controller';
import { OwnerOnlyGuard } from '../guards/owner-only.guard';

type Handler = (...args: never[]) => unknown;

interface RouteCase {
  route: string;
  handler: Handler;
  /** The four routes that already carried a throttle pair. */
  throttled: boolean;
}

const ROUTES: RouteCase[] = [
  {
    route: 'POST /message',
    handler: AssistantController.prototype.message,
    throttled: true,
  },
  {
    route: 'POST /execute',
    handler: AssistantController.prototype.execute,
    throttled: true,
  },
  {
    route: 'GET /conversations',
    handler: AssistantController.prototype.listConversations,
    throttled: false,
  },
  {
    route: 'POST /conversations',
    handler: AssistantController.prototype.createConversation,
    throttled: true,
  },
  {
    route: 'GET /conversations/:id',
    handler: AssistantController.prototype.getConversation,
    throttled: false,
  },
  {
    route: 'DELETE /conversations/:id',
    handler: AssistantController.prototype.deleteConversation,
    throttled: true,
  },
];

/** `ownerId` differs from `userId`, so forwarding the wrong one is visible. */
function owner(): payloadType {
  return { userId: randomUUID(), ownerId: randomUUID(), role: 'user' };
}

function setup() {
  const assistantService = {
    message: jest.fn(),
    execute: jest.fn(),
  };
  const conversationService = {
    list: jest.fn(),
    create: jest.fn(),
    findOwned: jest.fn(),
    remove: jest.fn(),
  };
  const controller = new AssistantController(
    assistantService as never,
    conversationService as never,
    new ResponseFactory(),
  );
  return { controller, assistantService, conversationService };
}

describe('AssistantController', () => {
  describe('route authorization', () => {
    it.each(ROUTES)('$route declares user and admin only', ({ handler }) => {
      expect(Reflect.getMetadata('roles', handler) as unknown).toEqual([
        'user',
        'admin',
      ]);
    });

    it.each(ROUTES)(
      '$route runs OwnerOnlyGuard before RolesGuard',
      ({ handler }) => {
        const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
          | unknown[]
          | undefined;

        expect(guards).toEqual(
          expect.arrayContaining([JwtAuthGuard, OwnerOnlyGuard, RolesGuard]),
        );
        // RolesGuard alone would answer with the generic English forbidden:
        // the employee must be refused by OwnerOnlyGuard first.
        expect(guards?.indexOf(OwnerOnlyGuard)).toBeLessThan(
          guards?.indexOf(RolesGuard) ?? -1,
        );
      },
    );

    it.each(ROUTES)(
      '$route keeps its throttle guard only where it was',
      ({ handler, throttled }) => {
        const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
          | unknown[]
          | undefined;

        if (throttled) {
          expect(guards).toContain(ThrottlerGuard);
        } else {
          expect(guards).not.toContain(ThrottlerGuard);
        }
      },
    );
  });

  describe('POST /message', () => {
    it('charges and stores the turn against the owner, not an employee id', async () => {
      const { controller, assistantService } = setup();
      const user = owner();
      const dto = { prompt: 'فروش امروز چقدر بود؟' } as never;
      const reply = { conversationId: randomUUID(), text: 'یک میلیون' };
      assistantService.message.mockResolvedValue(reply);

      const result = await controller.message(dto, user);

      expect(assistantService.message).toHaveBeenCalledWith(user.ownerId, dto);
      expect(result).toBeInstanceOf(DataResult);
      expect(result.data).toBe(reply);
    });

    it('falls back to userId when the token has no ownerId', async () => {
      const { controller, assistantService } = setup();
      const user: payloadType = {
        userId: randomUUID(),
        ownerId: '',
        role: 'user',
      };
      const dto = { prompt: 'فروش امروز؟' } as never;
      assistantService.message.mockResolvedValue({
        conversationId: randomUUID(),
        text: 'هیچ فروشی ثبت نشده',
      });

      await controller.message(dto, user);

      expect(assistantService.message).toHaveBeenCalledWith(user.userId, dto);
    });
  });

  describe('POST /execute', () => {
    it('runs the confirmed action as the owner and reports the applied key', async () => {
      const { controller, assistantService } = setup();
      const user = owner();
      const dto = { confirmation: true } as never;
      const data = { tool: 'price_update', result: 'updated' };
      assistantService.execute.mockResolvedValue(data);

      const result = await controller.execute(dto, user);

      expect(assistantService.execute).toHaveBeenCalledWith(user.ownerId, dto);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result).toMatchObject({
        data,
        messageKey: 'assistant.action_executed',
      });
    });

    it('selects the partial message key when the data reports an unfinished write', async () => {
      const { controller, assistantService } = setup();
      const user = owner();
      const data = {
        ok: false,
        message: 'assistant.action_partial',
        conversationId: randomUUID(),
        partial: { step: 'recipe', itemId: randomUUID() },
      };
      assistantService.execute.mockResolvedValue(data);

      const result = await controller.execute(
        { confirmation: true } as never,
        user,
      );

      expect(result).toMatchObject({
        data,
        messageKey: 'assistant.action_partial',
      });
    });
  });

  describe('GET /conversations', () => {
    it("pages the owner's threads", async () => {
      const { controller, conversationService } = setup();
      const user = owner();
      const query = { pageNumber: 4, pageSize: 25 } as never;
      const items = [{ id: randomUUID(), title: 'فروش' }];
      conversationService.list.mockResolvedValue({ items, total: 61 });

      const result = await controller.listConversations(query, user);

      expect(conversationService.list).toHaveBeenCalledWith(
        user.ownerId,
        query,
      );
      expect(result).toBeInstanceOf(PaginatedResult);
      expect(result).toMatchObject({ items, page: 4, limit: 25, total: 61 });
    });
  });

  describe('POST /conversations', () => {
    it('opens the thread under the owner', async () => {
      const { controller, conversationService } = setup();
      const user = owner();
      const data = { id: randomUUID(), title: '' };
      conversationService.create.mockResolvedValue(data);

      const result = await controller.createConversation(user);

      expect(conversationService.create).toHaveBeenCalledWith(user.ownerId);
      expect(result).toBeInstanceOf(DataResult);
      expect(result.data).toBe(data);
    });
  });

  describe('GET /conversations/:id', () => {
    it('reads a thread through the owner scope', async () => {
      const { controller, conversationService } = setup();
      const user = owner();
      const id = randomUUID();
      const data = { id, title: '', messages: [] };
      conversationService.findOwned.mockResolvedValue(data);

      const result = await controller.getConversation(id, user);

      expect(conversationService.findOwned).toHaveBeenCalledWith(
        user.ownerId,
        id,
      );
      expect(result).toBeInstanceOf(DataResult);
      expect(result.data).toBe(data);
    });
  });

  describe('DELETE /conversations/:id', () => {
    it('deletes through the owner scope and reports the deleted key', async () => {
      const { controller, conversationService } = setup();
      const user = owner();
      const id = randomUUID();
      const data = { deleted: true } as const;
      conversationService.remove.mockResolvedValue(data);

      const result = await controller.deleteConversation(id, user);

      expect(conversationService.remove).toHaveBeenCalledWith(user.ownerId, id);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result).toMatchObject({
        data,
        messageKey: 'assistant.conversation_deleted',
      });
    });
  });
});
