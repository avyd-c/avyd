import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class CreateMediaDto {
  /**
   * Repo-relative path of the file already written under ./uploads by
   * UploadFormInterceptor. Optional at the DTO level only so a request
   * with no file part is answered with the `media.file_required` i18n key
   * instead of a raw class-validator message.
   */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  file?: string;

  /**
   * One flat label. The regex rejects '/', '.', spaces and separators, so
   * a folder can never become a path and there is no folder tree.
   */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(/^[\p{L}\p{N}_-]+$/u)
  folder?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}
