import { applyHttpGlobals } from './apply-http-globals';

function setup() {
  const app = {
    get: jest.fn(),
    useGlobalInterceptors: jest.fn(),
    useGlobalFilters: jest.fn(),
    useGlobalPipes: jest.fn(),
  };
  return { app };
}

describe('applyHttpGlobals', () => {
  it('wires the interceptor, filter and pipe from the application injector', () => {
    const { app } = setup();
    const interceptor = { name: 'interceptor' };
    const filter = { name: 'filter' };
    const i18n = { t: jest.fn((key: string) => key) };
    app.get
      .mockReturnValueOnce(interceptor)
      .mockReturnValueOnce(filter)
      .mockReturnValueOnce(i18n);

    applyHttpGlobals(app as never);

    // One source for production boot and the e2e suite: the same three
    // globals, resolved from the injector rather than constructed by hand.
    expect(app.useGlobalInterceptors).toHaveBeenCalledWith(interceptor);
    expect(app.useGlobalFilters).toHaveBeenCalledWith(filter);
    expect(app.useGlobalPipes).toHaveBeenCalledTimes(1);
    expect(app.get).toHaveBeenCalledTimes(3);
  });
});
