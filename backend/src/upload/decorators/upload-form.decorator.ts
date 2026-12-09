import { applyDecorators, SetMetadata, UseInterceptors } from '@nestjs/common';
import { UploadFormInterceptor } from '../interceptors/upload-form.interceptor';

export function UploadForm(uploadPath = './uploads') {
  return applyDecorators(
    SetMetadata('uploadPath', uploadPath),
    UseInterceptors(UploadFormInterceptor),
  );
}
