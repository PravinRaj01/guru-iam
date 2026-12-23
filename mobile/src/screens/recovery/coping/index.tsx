// Coping tools on one page, in four regions: box breathing, guided
// meditations, quick things to try and today's affirmation.
import { Affirmations } from "./affirmations";
import { Breathing } from "./breathing";
import { Meditations } from "./meditations";
import { QuickTools } from "./quick-tools";

export function Coping() {
  return (
    <>
      <Breathing />
      <Meditations />
      <QuickTools />
      <Affirmations />
    </>
  );
}
