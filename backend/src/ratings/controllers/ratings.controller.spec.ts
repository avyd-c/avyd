import { randomUUID } from 'crypto';
import { RatingsController } from './ratings.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import { DataResult, MessageResult } from 'src/common/response/result';

const ownerId = randomUUID();
const itemId = randomUUID();

function setup() {
  const ratingsService = {
    createRating: jest.fn(),
    listRatings: jest.fn(),
    listOwnerRatings: jest.fn(),
    updateRating: jest.fn(),
  };
  const results = new ResponseFactory();
  const controller = new RatingsController(ratingsService as never, results);
  return { controller, ratingsService };
}

describe('RatingsController', () => {
  it('forwards the client IP into the rating write cap', async () => {
    const { controller, ratingsService } = setup();
    const saved = {
      id: randomUUID(),
      itemId,
      stars: 5,
      comment: '',
      createdAt: new Date(),
    };
    ratingsService.createRating.mockResolvedValue(saved);
    const dto = { itemId, deviceId: 'device-1', stars: 5 } as never;

    const result = await controller.createRating(dto, {
      ip: '198.51.100.7',
    } as never);

    expect(ratingsService.createRating).toHaveBeenCalledWith(
      dto,
      '198.51.100.7',
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('rating.rating_saved');
  });

  it('returns the owner aggregate with the page query when the caller owns the item', async () => {
    const { controller, ratingsService } = setup();
    const owned = { itemId, average: 5, count: 1, items: [] };
    ratingsService.listOwnerRatings.mockResolvedValue(owned);
    const query = { itemId, pageNumber: 2, pageSize: 5 } as never;

    const result = await controller.listRatings(query, {
      user: { userId: ownerId, role: 'user' },
    } as never);

    expect(ratingsService.listOwnerRatings).toHaveBeenCalledWith(
      ownerId,
      itemId,
      query,
    );
    expect(result).toBeInstanceOf(DataResult);
    expect(result.data).toBe(owned);
  });

  it('falls back to the public aggregate for a foreign item', async () => {
    const { controller, ratingsService } = setup();
    const publicAggregate = { itemId, average: 5, count: 1, items: [] };
    ratingsService.listOwnerRatings.mockResolvedValue(null);
    ratingsService.listRatings.mockResolvedValue(publicAggregate);
    const query = { itemId, pageNumber: 1, pageSize: 20 } as never;

    const result = await controller.listRatings(query, {
      user: { userId: ownerId, role: 'user' },
    } as never);

    expect(ratingsService.listRatings).toHaveBeenCalledWith(itemId, query);
    expect(result.data).toBe(publicAggregate);
  });

  it('skips the owner path for an anonymous caller', async () => {
    const { controller, ratingsService } = setup();
    ratingsService.listRatings.mockResolvedValue({
      itemId,
      average: 0,
      count: 0,
      items: [],
    });
    const query = { itemId } as never;

    await controller.listRatings(query, {} as never);

    expect(ratingsService.listOwnerRatings).not.toHaveBeenCalled();
    expect(ratingsService.listRatings).toHaveBeenCalledWith(itemId, query);
  });

  it('forwards the owner id on moderation and returns the updated message', async () => {
    const { controller, ratingsService } = setup();
    ratingsService.updateRating.mockResolvedValue({
      id: randomUUID(),
      itemId,
      stars: 5,
      comment: '',
      createdAt: new Date(),
      visible: false,
    });
    const dto = { id: randomUUID(), visible: false } as never;

    const result = await controller.updateRating(dto, {
      userId: ownerId,
    } as never);

    expect(ratingsService.updateRating).toHaveBeenCalledWith(ownerId, dto);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('rating.rating_updated');
  });
});
