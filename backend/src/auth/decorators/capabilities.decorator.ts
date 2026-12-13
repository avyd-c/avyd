import { SetMetadata } from '@nestjs/common';
import type { EmployeeCapability } from 'src/employee/employee-capabilities';

/** Metadata key read by `CapabilitiesGuard`. */
export const REQUIRED_CAPABILITIES = 'requiredCapabilities';

/**
 * Requires the caller to hold every listed employee capability.
 *
 * Only employee tokens are filtered: the owner and the platform admin keep
 * full access. Like `@Throttle`, the decorator alone enforces nothing — the
 * route must also list `CapabilitiesGuard` after `JwtAuthGuard`:
 *
 * ```ts
 * @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
 * @RequireCapabilities('orders:write')
 * ```
 */
export const RequireCapabilities = (...capabilities: EmployeeCapability[]) =>
  SetMetadata(REQUIRED_CAPABILITIES, capabilities);
