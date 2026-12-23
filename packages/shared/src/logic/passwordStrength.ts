// The strength rule sign-up and password reset share (#131, #145).

// The same minimum as the backend's sign-up and reset (schemas/auth.py). Sign-in
// has none, so passwords made under the old 6-character rule still work.
export const PASSWORD_MIN = 8;

// Length matters most; mixing kinds of character and avoiding repeats help.
// "aaaaaaaaaa" is weak however long it is.
export function passwordStrength(value: string): "weak" | "medium" | "strong" {
  if (value.length < PASSWORD_MIN || new Set(value).size < 4) return "weak";
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(value)).length;
  const score = Number(value.length >= 12) + Number(value.length >= 16) + Number(kinds >= 2) + Number(kinds >= 3);
  return score >= 3 ? "strong" : score >= 1 ? "medium" : "weak";
}

export const STRENGTH = {
  weak: { label: "auth.passwordWeak", color: "text-destructive" },
  medium: { label: "auth.passwordMedium", color: "text-warning-strong" },
  strong: { label: "auth.passwordStrong", color: "text-success" },
} as const;
