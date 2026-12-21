// Cell formatters shared by spreadsheet exports.

/** "very_unlikely" -> "Very unlikely". Empty input stays empty. */
export function humanizeEnum(value: string | null | undefined): string {
  if (!value) return '';
  const spaced = value.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** UTC calendar date, e.g. `2026-12-21`. */
export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Prisma select for the member fields `memberDisplayName` reads. */
export const MEMBER_NAME_EMAIL_SELECT = {
  select: { user: { select: { name: true, email: true } } },
} as const;

type MemberWithUser = { user: { name: string | null; email: string } } | null;

/** A member's name, falling back to their email; empty when there is no member. */
export function memberDisplayName(member: MemberWithUser): string {
  return member?.user.name?.trim() || member?.user.email || '';
}
