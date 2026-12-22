import { Button } from "@/components/ui/button";
import { TrendingUp, BookOpen, Target, AlertCircle } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";

interface QuickActionsProps {
  onAction: (message: string) => void;
  compact?: boolean;
}

const QuickActions = ({ onAction, compact }: QuickActionsProps) => {
  const { t } = useLanguage();

  // At most four, so the choice stays quick (Miller's law, #129).
  const actions = [
    {
      icon: AlertCircle,
      label: t("chatbot.qa.struggling"),
      message: t("chatbot.qa.strugglingMsg"),
    },
    {
      icon: TrendingUp,
      label: t("chatbot.qa.howAmIDoing"),
      message: t("chatbot.qa.howAmIDoingMsg"),
    },
    {
      icon: Target,
      label: t("chatbot.qa.setGoal"),
      message: t("chatbot.qa.setGoalMsg"),
    },
    {
      icon: BookOpen,
      label: t("chatbot.qa.journalInsights"),
      message: t("chatbot.qa.journalInsightsMsg"),
    },
  ];

  if (compact) {
    return (
      // Two by two on phones so all four show; one row when there's room.
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {actions.map((action) => (
          <Button
            key={action.label}
            variant="outline"
            size="sm"
            onClick={() => onAction(action.message)}
            className="h-auto min-h-9 justify-start whitespace-normal py-1.5 text-left"
          >
            <action.icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {action.label}
          </Button>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-2 w-full max-w-md mx-auto">
      {actions.map((action) => (
        <Button
          key={action.label}
          variant="outline"
          onClick={() => onAction(action.message)}
          className="justify-start h-auto py-3 w-full"
        >
          <action.icon className="h-4 w-4 mr-2 shrink-0" />
          <span className="text-left truncate">{action.label}</span>
        </Button>
      ))}
    </div>
  );
};

export default QuickActions;