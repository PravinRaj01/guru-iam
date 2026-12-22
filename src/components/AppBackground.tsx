import { useBackground } from "@/hooks/useBackground";

/**
 * The page background behind every signed-in screen (#120): the chosen built-in
 * image under a wash of the page colour, so cards and text keep their contrast.
 * Without a choice the shell's own calm gradient shows through.
 */
export function AppBackground() {
  const src = useBackground();
  if (!src) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0">
      <div
        className="absolute inset-0 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: `url(${src})` }}
      />
      <div className="absolute inset-0 bg-background/40 dark:bg-background/85" />
    </div>
  );
}
