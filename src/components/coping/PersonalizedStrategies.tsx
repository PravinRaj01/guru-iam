import { useState } from "react";
import { suggestCopingStrategies } from "@guru/shared/api/aiService";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Sparkles, ChevronRight } from "lucide-react";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { errorMessage } from "@guru/shared/logic/errors";
import { Section } from "@/components/blocks/Section";
import { useLanguage } from "@/contexts/LanguageContext";
import { useCopingToday } from "@/hooks/useCopingToday";
import { DoneToday } from "@/components/coping/DoneToday";

interface Strategy {
  title: string;
  description: string;
  actionSteps: string[];
}

export function PersonalizedStrategies() {
  const { t } = useLanguage();
  const coping = useCopingToday();
  const [loading, setLoading] = useState(false);
  const [situation, setSituation] = useState("");
  const [strategies, setStrategies] = useState<Strategy[]>([]);
  const { toast } = useToast();

  const generateStrategies = async () => {
    if (!situation.trim()) {
      toast({
        title: t("coping.situationNeeded"),
        description: t("coping.situationNeededDesc"),
        variant: "destructive",
      });
      return;
    }

    setLoading(true);
    try {
      const data = await suggestCopingStrategies(situation);
      setStrategies(data.strategies || []);
      setSituation("");
    } catch (error) {
      toast({
        title: t("coping.strategiesFailed"),
        description: errorMessage(error),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Section title={t("coping.aiTitle")} description={t("coping.aiHint")}>
      <div className="space-y-6">
        <div className="space-y-4">
          <Textarea
            placeholder={t("coping.situationPlaceholder")}
            aria-label={t("coping.aiTitle")}
            value={situation}
            onChange={(e) => setSituation(e.target.value)}
            rows={3}
            className="resize-none"
          />
          <Button
            onClick={generateStrategies}
            disabled={loading || !situation.trim()}
            className="w-full bg-gradient-primary"
          >
            <Sparkles className="h-4 w-4 mr-2" />
            {t("coping.getStrategies")}
          </Button>
        </div>

        {loading ? (
          <div className="space-y-4">
            <LoadingSkeleton className="h-[100px] w-full" />
            <LoadingSkeleton className="h-[100px] w-full" />
            <LoadingSkeleton className="h-[100px] w-full" />
          </div>
        ) : strategies.length > 0 ? (
          <div className="space-y-4">
            {strategies.map((strategy, idx) => (
              <Card key={idx} className="bg-muted/40 hover:bg-muted transition-colors">
                <CardContent className="p-4 space-y-3">
                  <h4 className="font-semibold text-lg">{strategy.title}</h4>
                  <p className="text-sm text-muted-foreground">{strategy.description}</p>
                  <div className="space-y-2">
                    {strategy.actionSteps.map((step, stepIdx) => (
                      <div key={stepIdx} className="flex items-start gap-2 text-sm">
                        <ChevronRight className="h-4 w-4 mt-1 text-brand" aria-hidden />
                        <p>{step}</p>
                      </div>
                    ))}
                  </div>
                  {coping.doneToday("strategy", strategy.title.slice(0, 200)) ? (
                    <DoneToday />
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      disabled={coping.recording}
                      onClick={() => coping.markDone("strategy", strategy.title.slice(0, 200))}
                    >
                      {t("coping.markDone")}
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        ) : null}
      </div>
    </Section>
  );
}