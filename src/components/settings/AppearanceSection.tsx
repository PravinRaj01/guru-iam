// Settings → Appearance (#119, #120, #130): light or dark mode, kept on this
// device; a built-in background, kept on the profile so it follows the member;
// and the app's language. Each applies the moment it's chosen.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { Ban, Check, Monitor, Moon, Sun } from "lucide-react";
import { Section } from "@/components/blocks/Section";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { useNavLabels } from "@/hooks/useNavLabels";
import { Switch } from "@/components/ui/switch";
import { languageNames, type Language } from "@guru/shared/i18n";
import { backgroundKey, useBackground } from "@/hooks/useBackground";
import { BACKGROUNDS } from "@/lib/backgrounds";
import { updateMyProfile } from "@guru/shared/api/profileService";
import { cn } from "@/lib/utils";

const MODES = [
  { id: "system", icon: Monitor, labelKey: "settings.mode.system" },
  { id: "light", icon: Sun, labelKey: "settings.mode.light" },
  { id: "dark", icon: Moon, labelKey: "settings.mode.dark" },
] as const;

function Group({
  id,
  title,
  hint,
  children,
}: {
  id: string;
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div>
        <h3 id={id} className="text-sm font-semibold">
          {title}
        </h3>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
    </section>
  );
}

export default function AppearanceCard() {
  const { t, language, setLanguage } = useLanguage();
  const { theme, setTheme } = useTheme();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const current = useBackground();
  const [navLabels, setNavLabels] = useNavLabels();
  const key = backgroundKey(user?.id);

  const save = useMutation({
    mutationFn: (src: string | null) => updateMyProfile({ background_image_url: src }),
    onMutate: async (src) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<string | null>(key);
      queryClient.setQueryData(key, src);
      return { previous };
    },
    onError: (_error, _src, context) => {
      queryClient.setQueryData(key, context?.previous ?? null);
      toast({ title: t("settings.backgroundFailed"), variant: "destructive" });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["profile"] }),
  });

  const choose = (src: string | null) => {
    if (src !== current) save.mutate(src);
  };

  const tiles = [
    { id: "none", src: null, labelKey: "settings.background.none" } as const,
    ...BACKGROUNDS,
  ];

  return (
    <Section title={t("settings.appearance")} description={t("settings.appearanceDesc")}>
      <div className="space-y-6">
        <Group id="appearance-mode" title={t("settings.mode")} hint={t("settings.modeHint")}>
          <div role="radiogroup" aria-labelledby="appearance-mode" className="grid grid-cols-3 gap-3">
            {MODES.map(({ id, icon: Icon, labelKey }) => {
              const selected = (theme ?? "system") === id;
              return (
                <Button
                  key={id}
                  role="radio"
                  aria-checked={selected}
                  variant={selected ? "default" : "outline"}
                  // Icon above the label on a phone, so Tamil's longer words fit.
                  className={cn(
                    "h-auto min-h-10 w-full flex-col gap-1 whitespace-normal px-2 py-2 leading-tight sm:flex-row sm:gap-2",
                    !selected && "hover:bg-muted/50",
                  )}
                  onClick={() => setTheme(id)}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="text-center">{t(labelKey)}</span>
                </Button>
              );
            })}
          </div>
        </Group>

        <Group
          id="appearance-background"
          title={t("settings.background")}
          hint={t("settings.backgroundHint")}
        >
          <div
            role="radiogroup"
            aria-labelledby="appearance-background"
            className="grid grid-cols-3 sm:grid-cols-5 gap-3"
          >
            {tiles.map(({ id, src, labelKey }) => {
              const selected = current === src;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={save.isPending}
                  onClick={() => choose(src)}
                  className="group flex flex-col items-center gap-1.5 rounded-lg text-xs focus-visible:outline-hidden disabled:opacity-60"
                >
                  <span
                    className={cn(
                      "relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border bg-gradient-calm bg-cover bg-center transition-shadow",
                      "group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background",
                      selected
                        ? "border-primary ring-2 ring-primary"
                        : "border-border group-hover:border-primary/50",
                    )}
                    style={src ? { backgroundImage: `url(${src})` } : undefined}
                  >
                    {!src && <Ban className="h-5 w-5 text-muted-foreground" />}
                    {selected && (
                      <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                  </span>
                  <span className={cn("truncate", selected ? "font-medium" : "text-muted-foreground")}>
                    {t(labelKey)}
                  </span>
                </button>
              );
            })}
          </div>
        </Group>

        {/* Same heading and hint sizes as the groups around it (#195). */}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <label htmlFor="appearance-nav-labels" className="text-sm font-semibold">
              {t("settings.navLabels")}
            </label>
            <p id="appearance-nav-labels-hint" className="text-xs text-muted-foreground">
              {t("settings.navLabelsHint")}
            </p>
          </div>
          <Switch
            id="appearance-nav-labels"
            checked={navLabels}
            onCheckedChange={setNavLabels}
            aria-describedby="appearance-nav-labels-hint"
            className="shrink-0"
          />
        </div>

        <Group id="appearance-language" title={t("settings.language")} hint={t("settings.languageDesc")}>
          <div role="radiogroup" aria-labelledby="appearance-language" className="grid grid-cols-3 gap-3">
            {(["en", "ms", "ta"] as Language[]).map((lang) => {
              const selected = language === lang;
              return (
                <Button
                  key={lang}
                  role="radio"
                  aria-checked={selected}
                  lang={lang}
                  variant={selected ? "default" : "outline"}
                  className={cn("h-auto min-h-10 w-full whitespace-normal px-2 py-2 leading-tight", !selected && "hover:bg-muted/50")}
                  onClick={() => setLanguage(lang)}
                >
                  {languageNames[lang]}
                </Button>
              );
            })}
          </div>
        </Group>
      </div>
    </Section>
  );
}
