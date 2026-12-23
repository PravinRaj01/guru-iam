// Every shared building block in its states, for checking light, dark, phone
// width and the three languages. Only routed in development (`bun run dev`).
import { useState } from "react";
import { BookOpen, Brain, Flame, HeartPulse, Moon, Smile, Target } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState } from "@/components/blocks/EmptyState";
import { ErrorState } from "@/components/blocks/ErrorState";
import { MetricCard } from "@/components/blocks/MetricCard";
import { CardSkeleton, ListSkeleton } from "@/components/blocks/PageLoading";
import { PlanBand } from "@/components/blocks/PlanBand";
import { Section } from "@/components/blocks/Section";
import { Stepper } from "@/components/blocks/Stepper";
import { WeekStrip } from "@/components/blocks/WeekStrip";
import { Button } from "@/components/ui/button";
import { dayKey } from "@guru/shared/logic/dates";
import { MOODS } from "@guru/shared/logic/mood";

const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return dayKey(d);
};

const sampleCheckIns = [0, 1, 2, 4, 5, 7, 8, 9, 11].map((n, i) => ({ date: daysAgo(n), mood: MOODS[i % MOODS.length].value }));

export default function BlocksPreview() {
  const [step, setStep] = useState(2);
  const [selected, setSelected] = useState<string>();
  const [retrying, setRetrying] = useState(false);

  return (
    <div className="min-h-full pb-10">
      <PageHeader title="Building blocks" subtitle="Development only: every shared block in its states." />
      <div className="mx-auto w-full max-w-6xl space-y-6 px-4 pt-4">
        <WeekStrip checkIns={sampleCheckIns} onSelectDay={setSelected} selected={selected} />

        <PlanBand
          steps={[
            { id: "check-in", label: "Check in", done: true, to: "/check-in" },
            { id: "breathe", label: "Two minutes of breathing", done: false, to: "/coping" },
            { id: "journal", label: "Write one line", done: false, to: "/journal" },
          ]}
        />

        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          <MetricCard icon={Flame} label="Streak" value={12} unit="days" caption="Best: 21 days" to="/progress" trend={{ kind: "dots", days: [true, true, false, true, true, true, true] }} />
          <MetricCard icon={Smile} label="Mood" value="Good" caption="Last 7 days" to="/progress" trend={{ kind: "sparkline", points: [3, 2, 3, 4, 4, 3, 4] }} />
          <MetricCard icon={Moon} label="Sleep" value={null} to="/wearables" empty={{ message: "Connect Google Health to see sleep.", action: { label: "Connect", to: "/wearables" } }} />
          <MetricCard icon={HeartPulse} label="Resting heart rate" value={64} unit="bpm" to="/wearables" trend={{ kind: "sparkline", points: [68, 67, 66, 66, 65, 64, 64] }} />
          <MetricCard icon={Target} label="Goals" value="2 / 5" caption="On track this week" to="/goals" />
          <MetricCard icon={Brain} label="AI insight" value={null} empty={{ message: "Check in for 3 days to get your first insight." }} />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Stepper" description="Shows where a member is in a flow with more than one step." actions={<Button variant="outline" size="sm" onClick={() => setStep((s) => (s % 3) + 1)}>Next step</Button>}>
            <Stepper current={step} total={3} label={["Your mood", "Your urges", "Notes and save"][step - 1]} />
          </Section>
          <Section title="Empty state" description="What a list shows before it has anything in it.">
            <EmptyState icon={BookOpen} title="No entries yet" description="Your journal entries show here." action={{ label: "Write your first entry", to: "/journal" }} />
          </Section>
          <Section title="Error state" description="What a data page shows when loading fails.">
            <ErrorState
              retrying={retrying}
              onRetry={() => {
                setRetrying(true);
                setTimeout(() => setRetrying(false), 1200);
              }}
            />
          </Section>
          <Section title="Loading" description="Skeletons shaped like the content.">
            <div className="space-y-4">
              <CardSkeleton />
              <ListSkeleton rows={2} />
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
