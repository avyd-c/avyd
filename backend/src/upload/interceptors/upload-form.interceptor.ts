import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  PayloadTooLargeException,
} from '@nestjs/common';
import { catchError, Observable } from 'rxjs';
import { set } from 'lodash';
import { UploadService } from '../upload.service';
import { UploadContext } from '../upload-context';
import { FastifyRequest } from 'fastify';
import { Reflector } from '@nestjs/core';
import { FileService } from '../file.service';
import { resolve as resolvePath } from 'node:path';

function isUnsafeField(fieldname: string): boolean {
  return (
    fieldname === '__proto__' ||
    fieldname === 'constructor' ||
    fieldname === 'prototype' ||
    fieldname.includes('__proto__') ||
    fieldname.includes('constructor.prototype')
  );
}

/**
 * Fields whose canonical type is a string in the DTO (`@IsString()`): the two
 * identifier columns of UpdateUserInfoDto and the admin's free-text
 * deactivation reason. The multipart interceptor has no access to the DTO, so
 * its content-based coercion cannot know that "14012345678" is a licence
 * number rather than a quantity, or that "12345" is a reason rather than an
 * id: Number() round-trips them exactly, they became numbers, and the DTO
 * rejected every save with a 400 (#37). These fields keep the raw text
 * untouched; real numeric fields (seatingCapacity, location, ...) keep their
 * existing conversion.
 */
const STRING_ONLY_FIELDS = new Set([
  'business_license_number',
  'tax_id',
  'reason',
]);

/** Leaf name of a possibly bracketed key: `user[tax_id]` -> `tax_id`. */
function leafFieldName(fieldname: string): string {
  const leaf = fieldname.slice(fieldname.lastIndexOf('[') + 1);
  return leaf.endsWith(']') ? leaf.slice(0, -1) : leaf;
}

@Injectable()
export class UploadFormInterceptor implements NestInterceptor {
  constructor(
    private readonly uploadService: UploadService,
    private readonly fileService: FileService,
    private readonly reflector: Reflector,
  ) {}

  private cleanupUploadedFiles(uploadedFiles: string[]): void {
    // Best-effort cleanup: a failed unlink must not mask the original error,
    // so each deletion floats with its own rejection handler.
    for (const filepath of uploadedFiles) {
      void this.fileService.deleteFile(filepath).catch((e) => {
        console.error('delete file error:', e);
      });
    }
  }

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const req: FastifyRequest = context.switchToHttp().getRequest();

    const uploadPath =
      this.reflector.get<string>('uploadPath', context.getHandler()) ??
      './uploads';

    if (
      typeof req.parts !== 'function' ||
      typeof req.isMultipart !== 'function' ||
      !req.isMultipart()
    ) {
      // A JSON body has no file parts, so every path it names is a claim.
      // Run the handler inside an ACTIVE BUT EMPTY context: MediaService then
      // rejects the claimed `file` with `media.file_required` instead of
      // treating the non-multipart request as an unguarded legacy caller.
      return UploadContext.run(new Set<string>(), () => next.handle());
    }

    const parts = req.parts();
    const dto: Record<string, any> = {};
    const uploadedFiles: string[] = [];
    const contextPaths = new Set<string>();

    try {
      for await (const part of parts) {
        if (part.type === 'file') {
          if (isUnsafeField(part.fieldname)) continue;
          const { path: savedPath } = await this.uploadService.uploadSingle(
            part,
            uploadPath,
          );

          set(dto, part.fieldname, savedPath);
          uploadedFiles.push(savedPath);
          // Resolved, matching `UploadContext.has()` comparison.
          contextPaths.add(resolvePath(savedPath));
        } else if (part.type === 'field') {
          if (isUnsafeField(part.fieldname)) continue;
          let value: any = part.value;
          const stringOnly = STRING_ONLY_FIELDS.has(
            leafFieldName(part.fieldname),
          );

          // 👇 تبدیل نوع بر اساس محتوا
          // A string-only field keeps the raw multipart text: no boolean,
          // numeric or JSON-array coercion can apply to it.
          if (!stringOnly) {
            if (value === 'true') {
              value = true;
            } else if (value === 'false') {
              value = false;
            } else if (typeof value === 'string' && value.trim() !== '') {
              const num = Number(value);
              // Canonical roundtrip only: '50' becomes 50, but '09123456789'
              // (a phone number, not a quantity), '1e3' and 'Infinity' stay
              // strings. A bare `!isNaN` check turned every phone-number
              // update into a number, which `@Matches(/^09\d{9}$/)` then
              // refused with a 400.
              if (Number.isFinite(num) && String(num) === value.trim()) {
                value = num;
              }
            }
            if (typeof value === 'string') {
              try {
                const arr: unknown = JSON.parse(value);
                if (Array.isArray(arr)) {
                  value = arr;
                }
              } catch {
                /* empty */
              }
            }
          }

          set(dto, part.fieldname, value);
        }
      }
    } catch (err) {
      // The parts loop threw after some files were already written
      // (uploadSingle rejects: invalid type, sharp process_failed,
      // save_failed, client abort mid-body). Delete the orphans before the
      // error propagates, or they linger on disk unreachable by any record.
      this.cleanupUploadedFiles(uploadedFiles);
      throw toUploadTooLargeOr(err);
    }

    req.body = dto;

    // The handler runs inside the request's upload context so services can
    // prove a `file` path was written by this request's own stream, not
    // guessed by another tenant's client.
    return UploadContext.run(contextPaths, () =>
      next.handle().pipe(
        catchError((err) => {
          this.cleanupUploadedFiles(uploadedFiles);
          throw toUploadTooLargeOr(err);
        }),
      ),
    );
  }
}

/**
 * `@fastify/multipart` aborts the stream with a raw driver error
 * (`code: FST_REQ_FILE_TOO_LARGE`) once a part exceeds the route limit. It is
 * never an HttpException, so without this mapping it would surface as a 500
 * with no i18n key.
 */
function toUploadTooLargeOr(err: unknown): unknown {
  if (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'FST_REQ_FILE_TOO_LARGE'
  ) {
    throw new PayloadTooLargeException('upload.too_large');
  }
  throw err;
}
