import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ExecuteAssistantDto } from './execute-assistant.dto';

async function validateBody(body: Record<string, unknown>) {
  const instance = plainToInstance(ExecuteAssistantDto, body);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

const actionId = '11111111-1111-4111-8111-111111111111';
const conversationId = '22222222-2222-4222-8222-222222222222';

const valid: Record<string, unknown> = {
  tool: 'stock_adjust',
  args: { itemId: 'i1', delta: -2, unit: 'kg' },
  confirmation: true,
  conversationId,
  actionId,
  confirmationText: 'تأیید میکنم',
};

describe('ExecuteAssistantDto', () => {
  it('accepts the confirmed proposal with its L3 phrase', async () => {
    expect(await validateBody(valid)).toHaveLength(0);
  });

  it('leaves actionId to the service so the legacy flag can opt in', async () => {
    const legacy = { ...valid };
    delete legacy.actionId;
    expect(await validateBody(legacy)).toHaveLength(0);
  });

  it('rejects a malformed actionId before any write can be attempted', async () => {
    const errors = await validateBody({ ...valid, actionId: 'not-a-uuid' });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('actionId');
  });

  it('rejects a non-string confirmation phrase', async () => {
    const errors = await validateBody({ ...valid, confirmationText: true });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('confirmationText');
  });

  it('rejects a non-boolean confirmation', async () => {
    const errors = await validateBody({ ...valid, confirmation: 'true' });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('confirmation');
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const errors = await validateBody({ ...valid, invented: 1 });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('invented');
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});
