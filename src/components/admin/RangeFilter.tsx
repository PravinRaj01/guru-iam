// The date range for an admin page (#133). One row above the charts; it scopes
// every number, chart and table under it, so they always agree.
import { SegmentedIndicator } from "@/components/blocks/SegmentedIndicator";
import { segmentedActive, segmentedColumns, segmentedItem, segmentedList } from "@/lib/segmented";
import { RANGES, type Range } from "@/lib/adminRange";
import { cn } from "@/lib/utils";

interface RangeFilterProps {
  value: Range;
  onChange: (value: Range) => void;
  className?: string;
}

export function RangeFilter({ value, onChange, className }: RangeFilterProps) {
  return (
    <div role="group" aria-label="Date range" className={cn("w-full sm:max-w-md", className)}>
      <div className={segmentedList} style={segmentedColumns(RANGES.length)}>
        <SegmentedIndicator active={value} memoryKey="admin-range" />
        {RANGES.map((range) => {
          const selected = range.value === value;
          return (
            <button
              key={range.label}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(range.value)}
              className={cn(segmentedItem, selected && segmentedActive)}
            >
              {range.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
