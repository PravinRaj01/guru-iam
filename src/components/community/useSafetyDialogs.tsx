// #289: one report dialog and one block dialog for a card or a list.
import { useState } from "react";
import { BlockDialog, ReportDialog, type SafetyTarget } from "./SafetyDialogs";

/** Report and block dialogs with one state each, for a card or a list. */
export function useSafetyDialogs(onDone: () => void) {
  const [reporting, setReporting] = useState<SafetyTarget | null>(null);
  const [blocking, setBlocking] = useState<SafetyTarget | null>(null);
  return {
    report: setReporting,
    block: setBlocking,
    dialogs: (
      <>
        <ReportDialog target={reporting} onClose={() => setReporting(null)} onDone={onDone} />
        <BlockDialog target={blocking} onClose={() => setBlocking(null)} onDone={onDone} />
      </>
    ),
  };
}
