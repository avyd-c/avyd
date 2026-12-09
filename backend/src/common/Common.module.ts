import { Module } from '@nestjs/common';
import { ResponseInterceptor } from './interceptors/response.interceptor';
import { AllExceptionsFilter } from './filters/all-exceptions.filter';
import { ResponseFactory } from './response/response.factory';

@Module({
  providers: [ResponseInterceptor, AllExceptionsFilter, ResponseFactory],
  exports: [ResponseFactory],
})
export class CommonModule {}
