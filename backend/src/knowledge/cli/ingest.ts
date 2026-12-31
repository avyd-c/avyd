import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { readdir, readFile } from 'fs/promises';
import { join, relative } from 'path';
import { PrismaModule } from '../../prisma/prisma.module';
import { KnowledgeModule } from '../knowledge.module';
import { KnowledgeService } from '../knowledge.service';
import type { KnowledgeSourceDocument } from '../knowledge-chunking';

/**
 * `knowledge:ingest <docs-root>` — load the markdown corpus into the
 * knowledge base (سند §۲: راهنماها با هر تغییر محصول بازبینی شوند).
 *
 * Run it after `prisma migrate deploy` whenever the guides change; a document
 * that left the tree is retired by {@link KnowledgeService.ingestAll}, so
 * stale content stops grounding answers. In production the docs are not in
 * the image — bind-mount them read-only:
 *
 *   docker compose run --rm -v "$PWD/docs:/knowledge:ro" backend \
 *     node dist/knowledge/cli/ingest.js /knowledge
 *
 * Exit code is non-zero only for a real failure (unreadable root, database
 * down); an empty tree is a warning, matching the fail-open deploy rule.
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    KnowledgeModule,
  ],
})
class IngestModule {}

async function walkMarkdown(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...(await walkMarkdown(path)));
    else if (entry.isFile() && entry.name.endsWith('.md')) files.push(path);
  }
  return files;
}

async function main(): Promise<void> {
  const root = process.argv[2];
  if (!root) {
    process.stderr.write('usage: ingest <docs-root>\n');
    process.exit(2);
  }
  const app = await NestFactory.createApplicationContext(IngestModule, {
    logger: ['error', 'warn'],
  });
  try {
    const knowledge = app.get(KnowledgeService);
    const files = await walkMarkdown(root);
    if (files.length === 0) {
      process.stderr.write(`no markdown documents under ${root}\n`);
      process.exitCode = 2;
      return;
    }
    const documents: KnowledgeSourceDocument[] = [];
    for (const file of files) {
      documents.push({
        sourcePath: relative(process.cwd(), file).split('\\').join('/'),
        content: await readFile(file, 'utf8'),
      });
    }
    const result = await knowledge.ingestAll(documents);
    process.stdout.write(
      `knowledge ingest: ${result.documents} documents, ${result.chunks} chunks, ${result.skipped} unchanged\n`,
    );
  } finally {
    await app.close();
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'unknown error';
  process.stderr.write(`knowledge ingest failed: ${message}\n`);
  process.exit(1);
});
