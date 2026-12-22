// One look for every row of tabs (#153): the page-header section tabs and
// in-page tabs such as Community's. Equal columns across the content width,
// an icon over the label on phones (beside it from sm up), and the active tab
// a raised card pill on a soft track.
export const segmentedList = "grid w-full gap-1 rounded-lg border bg-card/50 p-1 shadow-soft backdrop-blur-sm";

export const segmentedItem =
  "flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 whitespace-normal rounded-md px-1.5 py-1.5 text-center text-xs font-medium leading-tight text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:gap-1.5 sm:px-3 sm:text-sm";

/** For links, which mark the current page with aria-current. */
export const segmentedActive = "bg-card text-foreground shadow-soft";

/** Equal columns for n tabs, as an inline style (the count varies by section). */
export const segmentedColumns = (n: number) => ({ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` });
