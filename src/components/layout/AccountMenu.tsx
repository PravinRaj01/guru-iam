// The avatar menu in the top bar: Settings, Appearance, Language and Sign out (#124).
import { useNavigate } from "react-router";
import { useTheme } from "next-themes";
import { Globe, LogOut, Monitor, Moon, Palette, Settings, Sun, User } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { clearSessionInfo } from "@/hooks/useSessionManager";
import { languageNames, type Language } from "@/i18n";

const MODES = [
  { id: "system", icon: Monitor, labelKey: "settings.mode.system" },
  { id: "light", icon: Sun, labelKey: "settings.mode.light" },
  { id: "dark", icon: Moon, labelKey: "settings.mode.dark" },
] as const;

export function AccountMenu() {
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const { language, setLanguage, t } = useLanguage();
  const { signOut } = useAuth();
  const { toast } = useToast();

  const handleSignOut = async () => {
    clearSessionInfo();
    await signOut();
    toast({ title: t("settings.signOut"), description: t("shell.signedOut") });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("shell.accountMenu")}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full border bg-card text-brand">
          <User className="h-5 w-5" aria-hidden />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={() => navigate("/settings")}>
          <Settings className="mr-2 h-4 w-4" aria-hidden />
          {t("nav.settings")}
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Palette className="mr-2 h-4 w-4" aria-hidden />
            {t("settings.appearance")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
              {MODES.map(({ id, icon: Icon, labelKey }) => (
                <DropdownMenuRadioItem key={id} value={id}>
                  <Icon className="mr-2 h-4 w-4" aria-hidden />
                  {t(labelKey)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Globe className="mr-2 h-4 w-4" aria-hidden />
            {t("settings.language")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={language} onValueChange={(v) => setLanguage(v as Language)}>
              {(Object.keys(languageNames) as Language[]).map((lang) => (
                <DropdownMenuRadioItem key={lang} value={lang}>
                  {languageNames[lang]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={handleSignOut}>
          <LogOut className="mr-2 h-4 w-4" aria-hidden />
          {t("settings.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
