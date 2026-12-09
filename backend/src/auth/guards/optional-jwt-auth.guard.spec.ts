import { OptionalJwtAuthGuard } from './optional-jwt-auth.guard';
import { payloadType } from '../interfaces/jwt-payload.interface';

function owner(): payloadType {
  return {
    userId: '68f000000000000000000001',
    ownerId: '68f000000000000000000001',
    role: 'user',
  };
}

describe('OptionalJwtAuthGuard', () => {
  const guard = new OptionalJwtAuthGuard();

  it('passes a valid user through', () => {
    expect(guard.handleRequest(null, owner())).toEqual(owner());
  });

  it('resolves to null when the token fails instead of throwing', () => {
    expect(guard.handleRequest(new Error('jwt expired'), false)).toBeNull();
  });

  it('resolves to null when no user was extracted', () => {
    expect(guard.handleRequest(null, false)).toBeNull();
  });
});
