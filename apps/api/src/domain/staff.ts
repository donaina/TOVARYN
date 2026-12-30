// Staff directory (issue #179): who can be named in this institution.

export interface StaffMember {
  subject: string;
  displayName: string;
}

export interface StaffStore {
  /** Active staff of one institution, by name. */
  list(_tenantId: string): Promise<StaffMember[]>;
  /** One active staff member, or null. */
  get(_tenantId: string, _subject: string): Promise<StaffMember | null>;
}

export const UNKNOWN_ASSIGNEE_MESSAGE = "No active staff member of this institution has that ID.";
