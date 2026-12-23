import { Badge } from "@/components/ui/badge";
import { Frown, Loader2, Meh, Smile } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { TONE_KEYS, toneOf } from "@guru/shared/logic/sentiment";

interface SentimentBadgeProps {
  sentiment: string | null | undefined;
  isAnalyzing?: boolean;
}

const TONE_STYLE = {
  positive: { icon: Smile, className: "bg-success/10 text-success border-success/20" },
  negative: { icon: Frown, className: "bg-destructive/10 text-destructive border-destructive/20" },
  neutral: { icon: Meh, className: "bg-muted text-muted-foreground" },
};

const SentimentBadge = ({ sentiment, isAnalyzing }: SentimentBadgeProps) => {
  const { t } = useLanguage();

  if (isAnalyzing) {
    return (
      <Badge variant="outline" className="gap-1">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
        {t("journal.analysing")}
      </Badge>
    );
  }

  if (!sentiment) return null;

  const tone = toneOf(sentiment);
  const { icon: Icon, className } = TONE_STYLE[tone];
  return (
    <Badge className={className}>
      <Icon className="mr-1 h-3 w-3" aria-hidden />
      {t(TONE_KEYS[tone])}
    </Badge>
  );
};

export default SentimentBadge;
