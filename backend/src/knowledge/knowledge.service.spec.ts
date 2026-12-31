import { KnowledgeService } from './knowledge.service';

/** Typed matcher helpers (see assistant-conversation.service.spec). */
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);
const arrayContaining = (expected: unknown[]): unknown =>
  expect.arrayContaining(expected);

function setup() {
  const tx = {
    knowledgeDocument: { upsert: jest.fn().mockResolvedValue({ id: 'doc1' }) },
    knowledgeChunk: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (run: (client: unknown) => Promise<unknown>) =>
      run(tx),
    ),
    knowledgeDocument: {
      findUnique: jest.fn().mockResolvedValue(null),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    knowledgeChunk: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const embeddings = { embed: jest.fn().mockResolvedValue(null) };
  const service = new KnowledgeService(prisma as never, embeddings as never);
  return { service, prisma, tx, embeddings };
}

describe('KnowledgeService.ingest', () => {
  it('writes chunks for a new document and is keyword-only when embeddings are off', async () => {
    const { service, tx } = setup();
    const result = await service.ingest([
      { sourcePath: 'docs/a.md', content: '# رسپی\nاز رسپی تعریف کنید.\n' },
    ]);
    expect(result).toEqual({ documents: 1, chunks: 1, skipped: 0 });
    expect(tx.knowledgeChunk.createMany).toHaveBeenCalledWith(
      objectContaining({
        data: arrayContaining([
          objectContaining({ heading: 'رسپی', embedding: [] }),
        ]),
      }),
    );
  });

  it('skips an unchanged document by content hash (idempotent)', async () => {
    const { service, prisma, tx } = setup();
    const { knowledgeContentHash } = await import('./knowledge-chunking');
    prisma.knowledgeDocument.findUnique.mockResolvedValue({
      contentHash: knowledgeContentHash('# ر\nمتن\n'),
      isDeleted: false,
    });
    const result = await service.ingest([
      { sourcePath: 'docs/a.md', content: '# ر\nمتن\n' },
    ]);
    expect(result.skipped).toBe(1);
    expect(tx.knowledgeChunk.createMany).not.toHaveBeenCalled();
  });

  it('ingestAll retires documents that left the tree', async () => {
    const { service, prisma } = setup();
    await service.ingestAll([
      { sourcePath: 'docs/a.md', content: '# ر\nمتن\n' },
    ]);
    expect(prisma.knowledgeDocument.updateMany).toHaveBeenCalledWith(
      objectContaining({
        where: objectContaining({
          sourcePath: { notIn: ['docs/a.md'] },
        }),
        data: { isDeleted: true },
      }),
    );
  });
});

describe('KnowledgeService.retrieve', () => {
  it('returns [] (honest abstention) when nothing matches', async () => {
    const { service, prisma } = setup();
    prisma.knowledgeChunk.findMany.mockResolvedValue([
      {
        id: 'c1',
        heading: 'رسپی',
        content: 'تعریف رسپی در وب',
        contentNorm: 'رسپی تعریف رسپی در وب',
        embedding: [],
        audience: [],
        feature: [],
        route: null,
        planGate: null,
        document: { sourcePath: 'docs/recipe.md' },
      },
    ]);
    await expect(service.retrieve('صندوق و شیفت')).resolves.toEqual([]);
    const hits = await service.retrieve('رسپی');
    expect(hits).toHaveLength(1);
    expect(hits[0].sourcePath).toBe('docs/recipe.md');
    expect(hits[0].chunkId).toBe('c1');
  });
});

describe('KnowledgeService.searchCatalog', () => {
  it('an exact topic wins and campaigns are honestly unpublished', () => {
    const { service } = setup();
    const [campaign] = service.searchCatalog('campaigns');
    expect(campaign.publishedWeb).toBe(false);
    expect(campaign.webPath).toBeNull();
  });

  it('free words match title/summary, unknown words match nothing', () => {
    const { service } = setup();
    expect(service.searchCatalog('میز و رزرو')[0]?.topic).toBe(
      'tables-reservations',
    );
    expect(service.searchCatalog('موجودی انبار')[0]?.topic).toBe('inventory');
  });
});
