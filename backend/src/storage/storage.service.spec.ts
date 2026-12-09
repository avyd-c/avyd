import { randomUUID } from 'crypto';
import { StorageService, toStorageKey, toStoragePath } from './storage.service';

describe('storage key canonicalization', () => {
  it('strips every recorded spelling to one key', () => {
    expect(toStorageKey('./uploads/media/a.jpg')).toBe('media/a.jpg');
    expect(toStorageKey('uploads/media/a.jpg')).toBe('media/a.jpg');
    expect(toStorageKey('/uploads/media/a.jpg')).toBe('media/a.jpg');
    expect(toStorageKey('media/a.jpg')).toBe('media/a.jpg');
  });

  it('builds the public path from any spelling', () => {
    expect(toStoragePath('./uploads/media/a.jpg')).toBe('uploads/media/a.jpg');
    expect(toStoragePath('media/a.jpg')).toBe('uploads/media/a.jpg');
  });
});

describe('StorageService (local driver)', () => {
  it('round-trips bytes through save/read/exists/delete', async () => {
    const service = new StorageService();
    expect(service.driver).toBe('local');

    const key = `test-tmp-storage/${randomUUID()}.jpg`;
    const bytes = Buffer.from('storage-bytes');

    const stored = await service.save(key, bytes, 'image/jpeg');
    expect(stored).toBe(`uploads/${key}`);

    await expect(service.exists(stored)).resolves.toBe(true);
    await expect(service.exists('./' + stored)).resolves.toBe(true);
    const back = await service.read(stored);
    expect(back.equals(bytes)).toBe(true);

    await service.delete(stored);
    await expect(service.exists(stored)).resolves.toBe(false);
    // Deleting twice is a no-op, never a failure.
    await service.delete(stored);
  });

  it('refuses keys that escape the uploads root', async () => {
    const service = new StorageService();
    await expect(
      service.save('../outside.jpg', Buffer.from('x'), 'image/jpeg'),
    ).rejects.toThrow();
    await expect(
      service.save('a/../../outside.jpg', Buffer.from('x'), 'image/jpeg'),
    ).rejects.toThrow();
  });
});
