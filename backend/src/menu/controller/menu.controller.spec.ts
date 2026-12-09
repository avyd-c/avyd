import { MenuController } from './menu.controller';

function setup() {
  const menuService = {
    getPublicMenuBySlug: jest.fn().mockResolvedValue({ slug: 'cafe' }),
  };
  const results = { data: jest.fn((payload: unknown) => payload) };
  const controller = new MenuController(menuService as never, results as never);
  return { controller, menuService, results };
}

describe('MenuController (public menu headers)', () => {
  it('sets a bounded public cache and a language Vary (#252)', async () => {
    const { controller, menuService, results } = setup();
    const reply = { header: jest.fn() };

    await controller.getPublicMenu('cafe', 'en', reply as never);

    expect(menuService.getPublicMenuBySlug).toHaveBeenCalledWith('cafe', 'en');
    expect(reply.header).toHaveBeenCalledWith(
      'Cache-Control',
      'public, max-age=60, stale-while-revalidate=300',
    );
    expect(reply.header).toHaveBeenCalledWith(
      'Vary',
      'Accept-Language, x-lang',
    );
    expect(results.data).toHaveBeenCalledWith({ slug: 'cafe' });
  });
});
