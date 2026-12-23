import { format } from "date-fns";

/** A day's key in the member's own time zone, such as "2026-12-22". */
export const dayKey = (date: Date) => format(date, "yyyy-MM-dd");
