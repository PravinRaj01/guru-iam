import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { PlayCircle, PauseCircle, Loader2, Info, Play, Pause, RotateCcw, Forward } from "lucide-react";
import { generateMeditation } from "@guru/shared/api/aiService";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { Section } from "@/components/blocks/Section";
import { useLanguage } from "@/contexts/LanguageContext";
import { useCopingToday } from "@/hooks/useCopingToday";
import { DoneToday } from "@/components/coping/DoneToday";
import { fill, type TranslationKey } from "@guru/shared/i18n";

// title and description stay in English: they are what the script is
// written from, and the spoken voice is English (#181). The card shows the
// translated keys.
interface Meditation {
  id: string;
  title: string;
  duration: number;
  description: string;
  audioUrl: string;
  titleKey: TranslationKey;
  descKey: TranslationKey;
  categoryKey: TranslationKey;
}

const meditations: Meditation[] = [
  {
    id: "1",
    title: "Mindful Urge Surfing",
    duration: 300,
    description: "Learn to observe and let go of cravings without acting on them.",
    audioUrl: "/meditations/urge-surfing.mp3",
    titleKey: "coping.med.urge",
    descKey: "coping.med.urgeDesc",
    categoryKey: "coping.med.cravings",
  },
  {
    id: "2",
    title: "Body Scan Relaxation",
    duration: 600,
    description: "Release tension and find calm through progressive relaxation.",
    audioUrl: "/meditations/body-scan.mp3",
    titleKey: "coping.med.body",
    descKey: "coping.med.bodyDesc",
    categoryKey: "coping.med.relaxation",
  },
  {
    id: "3",
    title: "Self-Compassion Practice",
    duration: 480,
    description: "Cultivate kindness towards yourself in moments of difficulty.",
    audioUrl: "/meditations/self-compassion.mp3",
    titleKey: "coping.med.compassion",
    descKey: "coping.med.compassionDesc",
    categoryKey: "coping.med.support",
  },
];

export function GuidedMeditations() {
  const { t, language } = useLanguage();
  const coping = useCopingToday();
  const [currentMeditation, setCurrentMeditation] = useState<Meditation | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [meditationScript, setMeditationScript] = useState<string>("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [showScriptDialog, setShowScriptDialog] = useState(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const { toast } = useToast();
  const isStoppingRef = useRef(false);
  const pausedTimeRef = useRef(0);

  useEffect(() => {
    const loadVoices = () => {
      const availableVoices = window.speechSynthesis.getVoices();
      if (availableVoices.length > 0) {
        setVoices(availableVoices);
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
    window.speechSynthesis.onvoiceschanged = loadVoices;
    loadVoices();

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      isStoppingRef.current = true;
      window.speechSynthesis.cancel();
    };
  }, []);

  const stopPlayback = (isManualStop = false) => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsSpeaking(false);
    setIsPlaying(false);
    setIsPaused(false);
    pausedTimeRef.current = 0;
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      isStoppingRef.current = isManualStop;
      window.speechSynthesis.cancel();
    }
  };

  const togglePauseResume = () => {
    if (!currentMeditation || !meditationScript) return;

    if (isSpeaking) {
      // Pause the playback
      window.speechSynthesis.pause();
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      pausedTimeRef.current = elapsedTime;
      setIsSpeaking(false);
      setIsPaused(true);
    } else if (isPaused) {
      // Resume the playback
      window.speechSynthesis.resume();
      timerRef.current = setInterval(() => setElapsedTime((t) => t + 1), 1000);
      setIsSpeaking(true);
      setIsPaused(false);
    }
  };

  const handleSelectMeditation = async (meditation: Meditation) => {
    if (currentMeditation?.id === meditation.id) {
      // Toggle play/pause if the same meditation is clicked again
      togglePauseResume();
      return;
    }

    stopPlayback(true);
    setCurrentMeditation(meditation);
    setElapsedTime(0);
    setIsLoading(true);

    try {
      const data = await generateMeditation({
        title: meditation.title,
        description: meditation.description,
        duration: meditation.duration,
      });

      setMeditationScript(data.script);
      setIsPlaying(true);
      speakMeditation(data.script, meditation.id);
    } catch (error) {
      toast({
        title: t("coping.meditationFailed"),
        description: t("coping.tryAgain"),
        variant: "destructive",
      });
      setCurrentMeditation(null);
    } finally {
      setIsLoading(false);
    }
  };

  const cleanScriptForDisplay = (script: string): string => {
    return script
      .replace(/\*\*(.*?)\*\*/g, '')
      .replace(/\((.*?)\)/g, '')
      .replace(/\[pause\]/gi, '\n\n')
      .replace(/\n\s*\n/g, '\n\n')
      .trim();
  };

  const speakMeditation = (script: string, meditationId: string) => {
    isStoppingRef.current = false;
    if (window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
    }
    if (timerRef.current) clearInterval(timerRef.current);
    setElapsedTime(0);

    const cleanScript = script
      .replace(/\*\*(.*?)\*\*/g, '')
      .replace(/\((.*?)\)/g, '')
      .replace(/\[pause\]/gi, '... ')
      .trim();

    const utterance = new SpeechSynthesisUtterance(cleanScript);
    utteranceRef.current = utterance;

    // Enhanced voice selection with more options
    const femaleVoice = 
      // Windows voices
      voices.find(v => v.lang.startsWith('en') && v.name.includes('Zira')) ||
      voices.find(v => v.lang.startsWith('en') && v.name.includes('Eva')) ||
      // macOS/iOS voices
      voices.find(v => v.lang.startsWith('en') && v.name.includes('Samantha')) ||
      voices.find(v => v.lang.startsWith('en') && v.name.includes('Victoria')) ||
      voices.find(v => v.lang.startsWith('en') && v.name.includes('Karen')) ||
      // Google voices
      voices.find(v => v.lang.startsWith('en') && v.name.toLowerCase().includes('female')) ||
      // Edge neural voices
      voices.find(v => v.lang.startsWith('en') && (v.name.includes('Aria') || v.name.includes('Jenny'))) ||
      // Fallback to any English voice
      voices.find(v => v.lang.startsWith('en'));
    
    if (femaleVoice) utterance.voice = femaleVoice;

    utterance.rate = 0.85;
    utterance.pitch = 1.0;
    utterance.volume = 0.9;

    utterance.onstart = () => {
      setIsSpeaking(true);
      setIsPaused(false);
      timerRef.current = setInterval(() => setElapsedTime((t) => t + 1), 1000);
    };

    utterance.onend = () => {
      if (!isStoppingRef.current) {
        setElapsedTime(currentMeditation?.duration || 0);
        coping.markDone("meditation", meditationId); // listened to the end
      }
      stopPlayback();
    };

    utterance.onerror = (e) => {
      if (e.error !== 'canceled') {
        toast({
          title: t("coping.audioFailed"),
          description: t("coping.audioFailedDesc"),
          variant: "destructive",
        });
        stopPlayback();
      }
    };

    window.speechSynthesis.speak(utterance);
  };

  const formatDuration = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${minutes}:${secs.toString().padStart(2, "0")}`;
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!currentMeditation) return;
    const progressBar = e.currentTarget;
    const rect = progressBar.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const percentage = x / rect.width;
    const newTime = Math.floor(percentage * currentMeditation.duration);
    
    setElapsedTime(newTime);
    toast({ title: t("coping.noSeek"), description: t("coping.noSeekDesc") });
  };

  return (
    <>
      <Section title={t("coping.meditationsTitle")} description={t("coping.meditationsHint")}>
        {language !== "en" && <p className="mb-3 text-xs text-muted-foreground">{t("coping.audioEnglish")}</p>}
        <ScrollArea className="h-[400px] pr-4">
          <div className="space-y-4">
            {meditations.map((meditation) => (
              <Card
                key={meditation.id}
                className={cn(
                  "relative overflow-hidden transition-all duration-300",
                  currentMeditation?.id === meditation.id
                    ? "bg-brand/10 border-brand"
                    : "hover:bg-muted/50"
                )}
              >
                <CardContent className="p-4">
                  {/* A real button, so a keyboard or switch user can start, pause and
                      resume (#187). View script sits outside it, never inside. */}
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-start justify-between gap-4 rounded-md text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    onClick={() => handleSelectMeditation(meditation)}
                    aria-label={`${
                      isLoading && currentMeditation?.id === meditation.id
                        ? t("common.loading")
                        : currentMeditation?.id === meditation.id && isSpeaking
                          ? t("coping.pause")
                          : t("coping.play")
                    }: ${t(meditation.titleKey)}`}
                    aria-describedby={`meditation-${meditation.id}-desc`}
                  >
                    <span className="flex-1">
                      <span className="mb-1 block font-semibold">{t(meditation.titleKey)}</span>
                      <span id={`meditation-${meditation.id}-desc`} className="mb-2 block text-sm text-muted-foreground">
                        {t(meditation.descKey)}
                      </span>
                      <span className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="bg-brand/10 text-brand px-2 py-1 rounded">
                          {t(meditation.categoryKey)}
                        </span>
                        <span className="text-muted-foreground">
                          {fill(t("coping.takes"), { minutes: Math.floor(meditation.duration / 60) })}
                        </span>
                        {coping.doneToday("meditation", meditation.id) && <DoneToday />}
                      </span>
                    </span>
                    <span className="flex h-10 w-10 items-center justify-center" aria-hidden>
                      {isLoading && currentMeditation?.id === meditation.id ? (
                        <Loader2 className="h-6 w-6 animate-spin text-brand" />
                      ) : currentMeditation?.id === meditation.id && isSpeaking ? (
                        <PauseCircle className="h-6 w-6 text-brand" />
                      ) : currentMeditation?.id === meditation.id && isPlaying ? (
                        <PlayCircle className="h-6 w-6 text-brand" />
                      ) : (
                        <PlayCircle className="h-6 w-6 text-muted-foreground" />
                      )}
                    </span>
                  </button>
                  {currentMeditation?.id === meditation.id && (
                    <div className="mt-4 space-y-3 animate-fade-in">
                      <div className="space-y-2">
                        <Progress 
                          value={(elapsedTime / (currentMeditation.duration || 1)) * 100} 
                          className="h-2 cursor-pointer" 
                          onClick={handleSeek} 
                        />
                        <div className="flex justify-between text-xs text-muted-foreground">
                          <span>{formatDuration(elapsedTime)}</span>
                          <span>{formatDuration(currentMeditation.duration)}</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <Button 
                          variant="ghost" 
                          size="sm" 
                          onClick={(e) => { 
                            e.stopPropagation(); 
                            setShowScriptDialog(true); 
                          }}
                        >
                          <Info className="h-4 w-4 mr-2" />
                          {t("coping.viewScript")}
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </ScrollArea>
      </Section>

      <Dialog open={showScriptDialog} onOpenChange={setShowScriptDialog}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto bg-card/95 backdrop-blur-xl">
          <DialogHeader>
            <DialogTitle>{currentMeditation && t(currentMeditation.titleKey)}</DialogTitle>
            <DialogDescription>{t("coping.scriptHint")}</DialogDescription>
          </DialogHeader>
          <ScrollArea className="h-[50vh] mt-4 bg-muted/30 rounded-lg p-4">
            <p className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
              {cleanScriptForDisplay(meditationScript)}
            </p>
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </>
  );
}