// The app's design tokens. Colours, radius and the type scale come from the
// web's src/index.css through @guru/shared/theme (MOBILE_PLAN.md §9), so both
// apps look the same; spacing follows the web's 4 px Tailwind steps.
import { colors, radius, type } from "@guru/shared/theme";

export type Scheme = "light" | "dark";
export type Palette = (typeof colors)[Scheme];

export { colors, radius, type };

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Alfa Slab One, loaded in the root layout: the wordmark and big numbers only. */
export const fonts = { display: "AlfaSlabOne_400Regular" } as const;

/** Touch targets are at least this tall (44 pt, MOBILE_PLAN.md §9). */
export const MIN_TOUCH = 44;
