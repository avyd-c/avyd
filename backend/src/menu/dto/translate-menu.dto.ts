import { IsIn, IsNotEmpty, IsString, IsUUID } from 'class-validator';
import { Transform } from 'class-transformer';
import { MENU_LANGUAGES } from '../menu-languages';

// The codes come from a language picker, so case and padding are normalised
// before `IsIn` ever sees them: ' EN ' is the same request as 'en'.
function trimLower(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

/**
 * Body of `POST /menu/translate-menu` — the menu to translate and the one
 * language everything should land in.
 *
 * Exactly two fields: the global pipe runs with `whitelist +
 * forbidNonWhitelisted`, so anything undeclared here is a 400.
 */
export class TranslateMenuDto {
  /** The menu whose name, description, categories and items get translated. */
  @IsUUID('all')
  id: string;

  /**
   * The target language. The service checks it is one of the menu's enabled
   * languages and not its default — both are business rules about the stored
   * menu, not about the request's shape.
   */
  @IsNotEmpty()
  @IsString()
  @IsIn(MENU_LANGUAGES as unknown as string[])
  @Transform(({ value }: { value: unknown }) => trimLower(value))
  to: string;
}
