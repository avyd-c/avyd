import { of, throwError, firstValueFrom } from 'rxjs';
import { PayloadTooLargeException } from '@nestjs/common';
import { UploadFormInterceptor } from './upload-form.interceptor';
import { UploadContext } from '../upload-context';

function setup(parts?: object[], uploadPath = './uploads/logos') {
  const uploadService = {
    uploadSingle: jest.fn(() =>
      Promise.resolve({ path: `${uploadPath}/9f.png` }),
    ),
  };
  const fileService = { deleteFile: jest.fn(() => Promise.resolve()) };
  const reflector = { get: jest.fn(() => uploadPath) };
  const interceptor = new UploadFormInterceptor(
    uploadService as never,
    fileService as never,
    reflector as never,
  );
  return { interceptor, uploadService, fileService, reflector };
}

/** A request whose multipart stream replays `parts` in order. */
function requestWith(parts: object[]) {
  const req: {
    body?: unknown;
    parts: () => object[];
    isMultipart: () => boolean;
  } = {
    parts: () => parts,
    isMultipart: () => true,
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => ({}),
  };
  return { req, context };
}

function fieldPart(fieldname: string, value: string) {
  return { type: 'field', fieldname, value };
}

function filePart(fieldname: string) {
  return {
    type: 'file',
    fieldname,
    mimetype: 'image/png',
    file: { truncated: false },
  };
}

async function bodyOf(parts: object[]) {
  const { interceptor } = setup(parts);
  const { req, context } = requestWith(parts);
  const next = { handle: () => of('ok') };
  await firstValueFrom(
    await interceptor.intercept(context as never, next as never),
  );
  return req.body as Record<string, unknown>;
}

describe('UploadFormInterceptor', () => {
  describe('type coercion', () => {
    it('turns a plain numeric string into a number', async () => {
      expect(await bodyOf([fieldPart('seatingCapacity', '50')])).toEqual({
        seatingCapacity: 50,
      });
    });

    it('keeps a phone number a string so `@Matches(/^09/)` still matches', async () => {
      // A bare `!isNaN` check read this as a quantity and every phone-number
      // update died with a 400.
      expect(await bodyOf([fieldPart('phonenumber', '09123456789')])).toEqual({
        phonenumber: '09123456789',
      });
    });

    it('keeps exponential and infinite spellings as strings', async () => {
      expect(await bodyOf([fieldPart('seatingCapacity', '1e3')])).toEqual({
        seatingCapacity: '1e3',
      });
      expect(await bodyOf([fieldPart('seatingCapacity', 'Infinity')])).toEqual({
        seatingCapacity: 'Infinity',
      });
    });

    it('keeps all-digit identifier fields strings so `@IsString()` accepts them', async () => {
      // Root cause #37: the content-based numeric coercion turned
      // "14012345678" into a number, which UpdateUserInfoDto's @IsString()
      // rejected with a 400. Saving an untouched user became impossible.
      expect(
        await bodyOf([
          fieldPart('business_license_number', '14012345678'),
          fieldPart('tax_id', '1234567890'),
        ]),
      ).toEqual({
        business_license_number: '14012345678',
        tax_id: '1234567890',
      });
    });

    it('keeps leading-zero, Persian-digit and mixed identifiers strings', async () => {
      // Leading zeros and non-ASCII digits already fail the canonical
      // roundtrip; assert them alongside an all-digit one so a future
      // "simplification" to a bare isNaN check cannot regress them.
      expect(await bodyOf([fieldPart('tax_id', '0012345678')])).toEqual({
        tax_id: '0012345678',
      });
      expect(
        await bodyOf([fieldPart('business_license_number', '۱۴۰۱۲۳۴۵۶۷۸')]),
      ).toEqual({ business_license_number: '۱۴۰۱۲۳۴۵۶۷۸' });
      expect(await bodyOf([fieldPart('tax_id', 'AB-12345')])).toEqual({
        tax_id: 'AB-12345',
      });
    });

    it('keeps a long all-digit identifier a string without precision loss', async () => {
      const longId = '140123456789012345678';
      expect(
        await bodyOf([fieldPart('business_license_number', longId)]),
      ).toEqual({ business_license_number: longId });
    });

    it('keeps a nested identifier field a string as well', async () => {
      expect(
        await bodyOf([
          fieldPart('user[business_license_number]', '14012345678'),
        ]),
      ).toEqual({ user: { business_license_number: '14012345678' } });
    });

    it('keeps the deactivation reason a string whatever it looks like', async () => {
      // Free text on the admin edit form: an all-digit reason ("12345") or a
      // boolean spelling ("true") must reach @IsString intact.
      expect(await bodyOf([fieldPart('reason', '12345')])).toEqual({
        reason: '12345',
      });
      expect(await bodyOf([fieldPart('reason', 'true')])).toEqual({
        reason: 'true',
      });
      expect(await bodyOf([fieldPart('reason', 'false')])).toEqual({
        reason: 'false',
      });
    });

    it('keeps real numeric fields numeric when the identifier fields are present', async () => {
      expect(
        await bodyOf([
          fieldPart('business_license_number', '14012345678'),
          fieldPart('tax_id', '1234567890'),
          fieldPart('seatingCapacity', '50'),
          fieldPart('location[0]', '35.6892'),
        ]),
      ).toEqual({
        business_license_number: '14012345678',
        tax_id: '1234567890',
        seatingCapacity: 50,
        location: [35.6892],
      });
    });

    it('turns boolean spellings into booleans', async () => {
      expect(await bodyOf([fieldPart('available', 'true')])).toEqual({
        available: true,
      });
      expect(await bodyOf([fieldPart('available', 'false')])).toEqual({
        available: false,
      });
    });

    it('parses a JSON array string into an array', async () => {
      expect(await bodyOf([fieldPart('gallery', '["a.png"]')])).toEqual({
        gallery: ['a.png'],
      });
    });

    it('reassembles bracket paths into nested objects', async () => {
      expect(
        await bodyOf([
          fieldPart('workingDays[0]', 'sat'),
          fieldPart('location[0]', '35.6892'),
          fieldPart('location[1]', '51.389'),
          fieldPart('workingHours[mon]', '09:00-18:00'),
        ]),
      ).toEqual({
        workingDays: ['sat'],
        location: [35.6892, 51.389],
        workingHours: { mon: '09:00-18:00' },
      });
    });
  });

  describe('safety', () => {
    it('drops prototype-polluting fieldnames instead of setting them', async () => {
      const body = await bodyOf([
        fieldPart('__proto__[isAdmin]', 'true'),
        fieldPart('name', 'Sara'),
      ]);

      expect(body).toEqual({ name: 'Sara' });
      expect(Object.prototype.hasOwnProperty.call({}, 'isAdmin')).toBe(false);
    });

    it('stores an uploaded file and hands its path on', async () => {
      const { interceptor, uploadService } = setup([filePart('logo')]);
      const { req, context } = requestWith([filePart('logo')]);
      const next = { handle: () => of('ok') };

      await firstValueFrom(
        await interceptor.intercept(context as never, next as never),
      );

      expect(uploadService.uploadSingle).toHaveBeenCalledTimes(1);
      expect(req.body).toEqual({ logo: './uploads/logos/9f.png' });
    });

    it('deletes uploaded files when the handler throws', async () => {
      const { interceptor, fileService } = setup([filePart('logo')]);
      const { context } = requestWith([filePart('logo')]);
      const next = {
        handle: () => throwError(() => new Error('validation failed')),
      };

      await expect(
        firstValueFrom(
          await interceptor.intercept(context as never, next as never),
        ),
      ).rejects.toThrow('validation failed');
      expect(fileService.deleteFile).toHaveBeenCalledWith(
        './uploads/logos/9f.png',
      );
    });

    it('deletes already-uploaded files when a later part fails', async () => {
      const { interceptor, uploadService, fileService } = setup();
      uploadService.uploadSingle
        .mockResolvedValueOnce({ path: './uploads/logos/first.png' } as never)
        .mockRejectedValueOnce(new Error('upload.process_failed'));
      const parts = [filePart('logo'), filePart('gallery')];
      const { context } = requestWith(parts);
      const next = { handle: jest.fn(() => of('ok')) };

      await expect(
        interceptor.intercept(context as never, next as never),
      ).rejects.toThrow('upload.process_failed');
      expect(fileService.deleteFile).toHaveBeenCalledWith(
        './uploads/logos/first.png',
      );
      expect(fileService.deleteFile).toHaveBeenCalledTimes(1);
      expect(next.handle).not.toHaveBeenCalled();
    });

    it('does not mask the loop error when cleanup itself fails', async () => {
      const errorSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      try {
        const { interceptor, uploadService, fileService } = setup();
        uploadService.uploadSingle
          .mockResolvedValueOnce({
            path: './uploads/logos/first.png',
          } as never)
          .mockRejectedValueOnce(new Error('upload.process_failed'));
        fileService.deleteFile.mockRejectedValueOnce(
          new Error('disk gone') as never,
        );
        const parts = [filePart('logo'), filePart('gallery')];
        const { context } = requestWith(parts);
        const next = { handle: jest.fn(() => of('ok')) };

        await expect(
          interceptor.intercept(context as never, next as never),
        ).rejects.toThrow('upload.process_failed');
        expect(fileService.deleteFile).toHaveBeenCalledWith(
          './uploads/logos/first.png',
        );
        expect(next.handle).not.toHaveBeenCalled();
      } finally {
        errorSpy.mockRestore();
      }
    });

    it('passes a non-multipart request through untouched', async () => {
      const { interceptor } = setup();
      const req: {
        body?: unknown;
        parts: () => object[];
        isMultipart: () => boolean;
      } = {
        body: { name: 'Sara' },
        parts: () => [],
        isMultipart: () => false,
      };
      const context = {
        switchToHttp: () => ({ getRequest: () => req }),
        getHandler: () => ({}),
      };
      const next = { handle: () => of('ok') };

      const out: unknown = await firstValueFrom(
        await interceptor.intercept(context as never, next as never),
      );

      expect(out).toBe('ok');
      expect(req.body).toEqual({ name: 'Sara' });
    });

    it('runs the handler inside the upload context tracking the written files', async () => {
      // Request-bound claim check: the service only trusts paths this
      // request's own stream wrote, so the interceptor must expose them via
      // UploadContext while the handler runs.
      const { interceptor } = setup([filePart('file')]);
      const { context } = requestWith([filePart('file')]);
      let seenActive = false;
      let seenHas = false;
      const next = {
        handle: () => {
          seenActive = UploadContext.isActive();
          seenHas = UploadContext.has('./uploads/logos/9f.png');
          return of('ok');
        },
      };

      await firstValueFrom(
        await interceptor.intercept(context as never, next as never),
      );

      expect(seenActive).toBe(true);
      expect(seenHas).toBe(true);
    });

    it('activates an empty upload context for a non-multipart body so a JSON `file` claim is never trusted', async () => {
      // Root cause #1: a JSON request used to bypass UploadContext entirely,
      // so MediaService only checked containment and accepted a path naming
      // another tenant's already-uploaded file. The interceptor must wrap even
      // non-multipart handlers in an active, EMPTY context.
      const { interceptor } = setup();
      const req: {
        body?: unknown;
        parts: () => object[];
        isMultipart: () => boolean;
      } = {
        body: { file: './uploads/media/victim.jpg' },
        parts: () => [],
        isMultipart: () => false,
      };
      const context = {
        switchToHttp: () => ({ getRequest: () => req }),
        getHandler: () => ({}),
      };
      let seenActive = false;
      let seenClaim = true;
      const next = {
        handle: () => {
          seenActive = UploadContext.isActive();
          seenClaim = UploadContext.has('./uploads/media/victim.jpg');
          return of('ok');
        },
      };

      await firstValueFrom(
        await interceptor.intercept(context as never, next as never),
      );

      expect(seenActive).toBe(true);
      expect(seenClaim).toBe(false);
      expect(req.body).toEqual({ file: './uploads/media/victim.jpg' });
    });

    it('never adds a client-sent `file` field to the request upload context', async () => {
      // Root cause #1, multipart form: a `file` FIELD is forwarded verbatim into
      // the dto, but only actual file PARTS are written and tracked. The field's
      // claimed path must not satisfy UploadContext.has().
      const { interceptor } = setup();
      const parts = [fieldPart('file', './uploads/media/victim.jpg')];
      const { context } = requestWith(parts);
      let seenClaim = true;
      const next = {
        handle: () => {
          seenClaim = UploadContext.has('./uploads/media/victim.jpg');
          return of('ok');
        },
      };

      await firstValueFrom(
        await interceptor.intercept(context as never, next as never),
      );

      expect(UploadContext.isActive()).toBe(false); // context is scoped to the handler
      expect(seenClaim).toBe(false);
    });

    it('answers 413 with the upload key when a part exceeds the multipart limit', async () => {
      // Fastify aborts the stream with FST_REQ_FILE_TOO_LARGE before
      // UploadService ever sees the bytes; without this mapping the raw
      // driver error falls through AllExceptionsFilter to a 500 with no key.
      const { interceptor, uploadService } = setup();
      uploadService.uploadSingle.mockRejectedValueOnce(
        Object.assign(new Error('request file too large'), {
          code: 'FST_REQ_FILE_TOO_LARGE',
          statusCode: 413,
        }) as never,
      );
      const { context } = requestWith([filePart('file')]);
      const next = { handle: jest.fn(() => of('ok')) };

      const failure = interceptor.intercept(context as never, next as never);

      await expect(failure).rejects.toBeInstanceOf(PayloadTooLargeException);
      await expect(failure).rejects.toThrow('upload.too_large');
      expect(next.handle).not.toHaveBeenCalled();
    });

    it('maps a downstream too-large error to 413 instead of rethrowing it raw', async () => {
      const { interceptor } = setup([filePart('logo')]);
      const { context } = requestWith([filePart('logo')]);
      const downstream = Object.assign(new Error('request file too large'), {
        code: 'FST_REQ_FILE_TOO_LARGE',
        statusCode: 413,
      });
      const next = { handle: () => throwError(() => downstream) };

      await expect(
        firstValueFrom(
          await interceptor.intercept(context as never, next as never),
        ),
      ).rejects.toThrow('upload.too_large');
    });
  });
});
