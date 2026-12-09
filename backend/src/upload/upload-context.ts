import { AsyncLocalStorage } from 'node:async_hooks';
import * as path from 'node:path';

/**
 * Request-bound set of file paths the upload interceptor wrote.
 *
 * `UploadFormInterceptor` runs the route handler inside `run()` with every
 * path it wrote, so `MediaService.create` can prove the `file` value came
 * from this request's own multipart stream rather than a guessed path under
 * `./uploads`. Comparison is on `path.resolve()` so `./uploads/a.jpg` and
 * `uploads/a.jpg` match the same entry.
 */
const storage = new AsyncLocalStorage<Set<string>>();

export class UploadContext {
  static run<T>(paths: Set<string>, fn: () => T): T {
    return storage.run(paths, fn);
  }

  static store(): Set<string> | undefined {
    return storage.getStore();
  }

  static add(filePath: string): void {
    storage.getStore()?.add(path.resolve(filePath));
  }

  static has(filePath: string): boolean {
    const store = storage.getStore();
    if (!store) return false;
    return store.has(path.resolve(filePath));
  }

  static isActive(): boolean {
    return storage.getStore() !== undefined;
  }
}
