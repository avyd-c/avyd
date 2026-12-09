import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { MENU_LANGUAGES } from '../menu-languages';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

// The codes come from a language picker, so case and padding are normalised
// before `IsIn` ever sees them: ' EN ' is the same request as 'en'.
function trimLower(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

/**
 * Body of `POST /menu/translate` — one piece of menu text and the pair it
 * should be translated between.
 *
 * Exactly three fields: the global pipe runs with `whitelist +
 * forbidNonWhitelisted`, so anything undeclared here is a 400.
 */
export class TranslateMenuTextDto {
  /** The menu content to translate: an item name, a description, a category. */
  @IsNotEmpty({ message: 'menu.translate_text_empty' })
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  text: string;

  @IsNotEmpty()
  @IsString()
  @IsIn(MENU_LANGUAGES as unknown as string[])
  @Transform(({ value }: { value: unknown }) => trimLower(value))
  from: string;

  @IsNotEmpty()
  @IsString()
  @IsIn(MENU_LANGUAGES as unknown as string[])
  @Transform(({ value }: { value: unknown }) => trimLower(value))
  to: string;
}
