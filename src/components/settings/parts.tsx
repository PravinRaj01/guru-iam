// The pieces every Settings section is built from (#130): a switch with its
// label and one-line hint, the settings that open under a switch, and the
// save row with a button named for what it saves.
import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useLanguage } from "@/contexts/LanguageContext";

interface SwitchRowProps {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Shown under the row while the switch is on, such as a time. */
  children?: ReactNode;
}

export function SwitchRow({ id, label, hint, checked, onCheckedChange, disabled, children }: SwitchRowProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 space-y-0.5">
          <Label htmlFor={id} className="flex items-center gap-2 leading-snug">
            {label}
          </Label>
          {hint && (
            <p id={`${id}-hint`} className="text-sm text-muted-foreground">
              {hint}
            </p>
          )}
        </div>
        <Switch
          id={id}
          checked={checked}
          onCheckedChange={onCheckedChange}
          disabled={disabled}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="shrink-0"
        />
      </div>
      {checked && children && (
        <div className="ml-1 flex flex-col gap-4 border-l-2 border-border pl-4 sm:flex-row sm:flex-wrap sm:items-end">
          {children}
        </div>
      )}
    </div>
  );
}

/** A label above a control that isn't a native input, such as the time wheel. */
export function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{label}</p>
      {children}
    </div>
  );
}

interface SaveRowProps {
  label: string;
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
}

/** The section's own save button: pressable only when something changed. */
export function SaveRow({ label, dirty, saving, onSave }: SaveRowProps) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-end">
      <p role="status" className="text-sm text-muted-foreground sm:mr-auto">
        {dirty ? t("settings.unsaved") : t("settings.upToDate")}
      </p>
      <Button type="button" onClick={onSave} disabled={!dirty || saving} className="w-full sm:w-auto">
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
        {label}
      </Button>
    </div>
  );
}
