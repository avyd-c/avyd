import { MetricsController } from './metrics.controller';

function setup() {
  const snapshot = {
    contentType: 'text/plain; version=0.0.4; charset=utf-8',
    body: '# HELP avyd_http_requests_total x\navyd_http_requests_total 0\n',
  };
  const metrics = { snapshot: jest.fn().mockResolvedValue(snapshot) };
  const reply = {
    header: jest.fn().mockReturnThis(),
    send: jest.fn().mockReturnThis(),
  };
  const controller = new MetricsController(metrics as never);
  return { controller, metrics, reply, snapshot };
}

describe('MetricsController', () => {
  it('answers with the content type and body of the registry', async () => {
    const { controller, reply, snapshot } = setup();

    await controller.scrape(reply as never);

    expect(reply.header).toHaveBeenCalledWith(
      'Content-Type',
      snapshot.contentType,
    );
    expect(reply.send).toHaveBeenCalledWith(snapshot.body);
  });

  it('sends the raw exposition, never the json envelope', async () => {
    const { controller, reply, snapshot } = setup();

    await controller.scrape(reply as never);

    const [sent] = reply.send.mock.calls[0] as [string];
    expect(sent).toBe(snapshot.body);
    // No request data is echoed and no envelope keys are added.
    expect(sent).not.toContain('success');
    expect(sent).not.toContain('statusCode');
    expect(sent).not.toContain('requestId');
  });

  it('does not send anything when the registry read fails', async () => {
    const { controller, metrics, reply } = setup();
    metrics.snapshot.mockRejectedValue(new Error('registry closed'));

    await expect(controller.scrape(reply as never)).rejects.toThrow(
      'registry closed',
    );
    expect(reply.header).not.toHaveBeenCalled();
    expect(reply.send).not.toHaveBeenCalled();
  });
});
