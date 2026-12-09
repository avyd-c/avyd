import type { menuType } from "@/store/menu/menuSlice";
import type { CartApi } from "@/components/orders/CartBar";

export interface PublicMenuProps {
  menu: menuType;
  /** Cart wiring for ordering; omitted on non-orderable previews. */
  cart?: CartApi | null;
  /** Per-item quantities, used as a small prop so rows can memoize. */
  quantities?: Map<string, number> | null;
}
