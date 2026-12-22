import { Bot, LifeBuoy, RefreshCw, Stethoscope, UserRound, Users, Sprout } from "lucide-react";
import { LegalPage, type LegalSection } from "@/components/legal/LegalPage";

const sections: LegalSection[] = [
  {
    id: "using",
    title: "Using I Am Sober",
    icon: Sprout,
    body: (
      <p>
        I Am Sober is a free app for tracking and supporting your recovery: check-ins, a journal,
        goals, coping tools, a community and an AI coach. By creating an account you agree to these
        terms and to the <a href="/privacy">privacy policy</a>. If you don't agree, please don't use
        the app.
      </p>
    ),
  },
  {
    id: "not-medical",
    title: "Not medical care",
    icon: Stethoscope,
    body: (
      <>
        <p>
          The app, its content and the AI coach are for support and self-reflection. They don't
          diagnose, treat or replace a doctor, counsellor or treatment programme.
        </p>
        <p>
          Stopping some substances suddenly, alcohol and benzodiazepines in particular, can be
          dangerous. Talk to a health professional before changing how you use them.
        </p>
      </>
    ),
  },
  {
    id: "crisis",
    title: "If you're in crisis",
    icon: LifeBuoy,
    body: (
      <>
        <p>The app isn't monitored around the clock and can't send help. If you're in danger or thinking of harming yourself, contact people who can help now:</p>
        <ul>
          <li>Emergency in Malaysia: <strong>999</strong></li>
          <li>Befrienders KL, 24 hours: <strong>03-7627 2929</strong></li>
          <li>Talian HEAL, 8 am to midnight: <strong>15555</strong></li>
          <li>United States: call or text <strong>988</strong></li>
          <li>Elsewhere: <a href="https://findahelpline.com" target="_blank" rel="noreferrer">findahelpline.com</a></li>
        </ul>
      </>
    ),
  },
  {
    id: "account",
    title: "Your account",
    icon: UserRound,
    body: (
      <ul>
        <li>Use a real email address and keep your password to yourself; you're responsible for what happens in your account.</li>
        <li>Your content stays yours. You let us store and show it only to run the app, including showing your community posts to other members.</li>
        <li>You can delete your account at any time in Settings. That removes your data permanently.</li>
      </ul>
    ),
  },
  {
    id: "community",
    title: "Community rules",
    icon: Users,
    body: (
      <>
        <p>The community works when everyone feels safe. Please:</p>
        <ul>
          <li>be kind, and don't harass, shame or threaten anyone;</li>
          <li>don't share other people's personal details;</li>
          <li>don't sell, promote or explain how to get substances;</li>
          <li>don't post spam, ads or anything illegal.</li>
        </ul>
        <p>Posts are checked automatically before they're published. We may remove content or close accounts that break these rules.</p>
      </>
    ),
  },
  {
    id: "ai-coach",
    title: "The AI coach",
    icon: Bot,
    body: (
      <ul>
        <li>The coach's answers are written by AI. They can be wrong, incomplete or out of date, so use your own judgement.</li>
        <li>Don't rely on it for medical, legal or emergency decisions.</li>
        <li>If you connect your own AI model, that provider's terms and costs apply to you.</li>
      </ul>
    ),
  },
  {
    id: "changes",
    title: "Changes, availability and liability",
    icon: RefreshCw,
    body: (
      <ul>
        <li>The app is provided as it is, without guarantees. Features may change, and it may sometimes be unavailable.</li>
        <li>As far as the law allows, we aren't liable for losses that come from using or not being able to use the app.</li>
        <li>If these terms change in a way that matters, we'll update the date above. Using the app after that means you accept the new terms.</li>
      </ul>
    ),
  },
];

export default function Terms() {
  return (
    <LegalPage
      title="Terms of use"
      updated="20 December 2026"
      intro="The ground rules for using I Am Sober. Read the summary, or jump to a section below."
      summary={[
        "The app supports your recovery; it isn't medical care.",
        "In a crisis, call 999 or Befrienders KL (03-7627 2929), not the app.",
        "Be kind in the community; posts are checked before they appear.",
        "AI answers can be wrong; use your own judgement.",
        "Your content is yours, and you can delete your account at any time.",
      ]}
      sections={sections}
      other={{ to: "/privacy", label: "Privacy policy" }}
    />
  );
}
