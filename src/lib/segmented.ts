// One look for every row of tabs (#153): the page-header section tabs and
// in-page tabs such as Community's. Equal columns across the content width,
// an icon over the label on phones (beside it from sm up), and the active tab
// a raised card pill on a soft track. The pill is a SegmentedIndicator that
// slides between items (#159), so the items themselves stay transparent.
export const segmentedList = "relative isolate grid w-full gap-1 rounded-lg border bg-card/50 p-1 shadow-soft backdrop-blur-sm";

export const segmentedItem =
  "relative z-10 flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 whitespace-normal rounded-md px-1.5 py-1.5 text-center text-xs font-medium leading-tight text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:gap-1.5 sm:px-3 sm:text-sm data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none";

/** The active item's text; the pill behind it is the SegmentedIndicator. */
export const segmentedActive = "text-foreground";

/** Equal columns for n tabs, as an inline style (the count varies by section). */
export const segmentedColumns = (n: number) => ({ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` });
