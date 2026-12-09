import { FileService } from './file.service';

function setup() {
  const storage = {
    delete: jest.fn(() => Promise.resolve()),
    exists: jest.fn(() => Promise.resolve(true)),
  };
  const service = new FileService(storage as never);
  return { service, storage };
}

describe('FileService', () => {
  describe('deleteFile', () => {
    it('deletes the original and its thumb/medium siblings', async () => {
      const { service, storage } = setup();

      await service.deleteFile('./uploads/media/a.png');

      expect(storage.delete).toHaveBeenCalledWith('./uploads/media/a.png');
      expect(storage.delete).toHaveBeenCalledWith(
        './uploads/media/a.thumb.png',
      );
      expect(storage.delete).toHaveBeenCalledWith(
        './uploads/media/a.medium.png',
      );
      expect(storage.delete).toHaveBeenCalledTimes(3);
    });

    it('does not fail the delete when a derivative is already gone', async () => {
      const { service, storage } = setup();
      storage.delete
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('missing thumb'))
        .mockResolvedValueOnce(undefined);

      await expect(
        service.deleteFile('uploads/media/a.png'),
      ).resolves.toBeUndefined();
      // The third delete still runs after the middle one rejects.
      expect(storage.delete).toHaveBeenCalledTimes(3);
    });

    it('is a silent no-op for an empty path', async () => {
      const { service, storage } = setup();

      await expect(service.deleteFile('')).resolves.toBeUndefined();
      expect(storage.delete).not.toHaveBeenCalled();
    });

    it('propagates real storage errors to the caller', async () => {
      const { service, storage } = setup();
      storage.delete.mockRejectedValueOnce(new Error('permission denied'));

      await expect(service.deleteFile('uploads/a.png')).rejects.toThrow(
        'permission denied',
      );
      // The original failed, so the derivative deletes must not run.
      expect(storage.delete).toHaveBeenCalledTimes(1);
    });
  });

  describe('fileExists', () => {
    it('returns false for an empty path without touching storage', async () => {
      const { service, storage } = setup();

      await expect(service.fileExists('')).resolves.toBe(false);
      expect(storage.exists).not.toHaveBeenCalled();
    });

    it('returns what storage reports', async () => {
      const { service, storage } = setup();
      storage.exists.mockResolvedValueOnce(false);

      await expect(service.fileExists('uploads/missing.png')).resolves.toBe(
        false,
      );
      await expect(service.fileExists('uploads/present.png')).resolves.toBe(
        true,
      );
    });
  });
});
