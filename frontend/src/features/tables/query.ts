/**
 * List query builders: the page's raw filter state → exactly the query the
 * backend DTOs accept. Empty strings and undefined keys are omitted (an empty
 * `?status=` would be an `IsIn` failure, not "no filter"), and numbers stay
 * numbers so axios serialises them cleanly.
 */

/** What axios sends: every value is stringified on the wire. */
export type ListQuery = Record<string, string | number | boolean>;

export interface TableListFilters {
  page?: number;
  limit?: number;
  isActive?: boolean;
  floorSectionId?: string;
  search?: string;
}

export interface FloorSectionListFilters {
  page?: number;
  limit?: number;
  search?: string;
}

export interface ReservationListFilters {
  page?: number;
  limit?: number;
  status?: string;
  tableId?: string;
}

export interface WaitlistListFilters {
  page?: number;
  limit?: number;
  status?: string;
}

function putPaging(query: ListQuery, filters: { page?: number; limit?: number }) {
  if (filters.page !== undefined) query.page = filters.page;
  if (filters.limit !== undefined) query.limit = filters.limit;
}

export function buildTableListQuery(
  filters: TableListFilters = {}
): ListQuery {
  const query: ListQuery = {};
  putPaging(query, filters);
  if (filters.isActive !== undefined) query.isActive = filters.isActive;
  if (filters.floorSectionId) query.floorSectionId = filters.floorSectionId;
  const search = filters.search?.trim();
  if (search) query.search = search;
  return query;
}

export function buildFloorSectionListQuery(
  filters: FloorSectionListFilters = {}
): ListQuery {
  const query: ListQuery = {};
  putPaging(query, filters);
  const search = filters.search?.trim();
  if (search) query.search = search;
  return query;
}

export function buildReservationListQuery(
  filters: ReservationListFilters = {}
): ListQuery {
  const query: ListQuery = {};
  putPaging(query, filters);
  if (filters.status) query.status = filters.status;
  if (filters.tableId) query.tableId = filters.tableId;
  return query;
}

export function buildWaitlistListQuery(
  filters: WaitlistListFilters = {}
): ListQuery {
  const query: ListQuery = {};
  putPaging(query, filters);
  if (filters.status) query.status = filters.status;
  return query;
}
