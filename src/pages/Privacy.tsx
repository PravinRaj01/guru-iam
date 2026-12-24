import { Bot, Database, Eye, HeartPulse, ServerCog, Trash2, Workflow } from "lucide-react";
import { LegalPage, type LegalSection } from "@/components/legal/LegalPage";

const USER_DATA_POLICY = "https://developers.google.com/terms/api-services-user-data-policy";

const sections: LegalSection[] = [
  {
    id: "what-we-store",
    title: "What we store",
    icon: Database,
    body: (
      <>
        <p>Only what you enter or connect:</p>
        <ul>
          <li><strong>Account:</strong> your email address, a hashed password (never the password itself) and the display name you choose.</li>
          <li><strong>Recovery records:</strong> sobriety date, check-ins (mood, cravings, notes), relapses, triggers, reflections, goals, achievements and coping activities.</li>
          <li><strong>Journal and coach chats:</strong> what you write in your journal and your conversations with the AI coach.</li>
          <li><strong>Community:</strong> posts, comments and reactions you share, and whether you're online right now.</li>
          <li><strong>Supporters:</strong> the name and email address of anyone you add as a supporter.</li>
          <li><strong>Notifications:</strong> your browser's push address or, in the Android app, your phone's push token, if you turn notifications on.</li>
          <li><strong>Health data:</strong> daily readings from Google Health or, in the Android app, Health Connect, only if you connect them (see section 4).</li>
        </ul>
        <p>Voice notes are turned into text and the audio isn't kept. There are no ads and no advertising or tracking cookies. Your sign-in is kept in your browser's local storage or, in the app, in your phone's secure storage.</p>
      </>
    ),
  },
  {
    id: "how-we-use-it",
    title: "How we use it",
    icon: Workflow,
    body: (
      <>
        <p>Your data is used only to run the app for you:</p>
        <ul>
          <li>to show your progress, streaks, charts and history;</li>
          <li>to send the reminders, weekly reports and milestone alerts you turn on;</li>
          <li>to let the AI coach answer with your own context;</li>
          <li>to keep accounts secure, for example by limiting repeated failed sign-ins.</li>
        </ul>
        <p>We don't sell your data, share it with advertisers or use it to build marketing profiles.</p>
      </>
    ),
  },
  {
    id: "ai-features",
    title: "AI features",
    icon: Bot,
    body: (
      <>
        <p>
          The coach, journal insights, motivation, meditations, coping suggestions and voice notes are
          answered by outside AI services: <strong>Groq</strong>, <strong>Google Gemini</strong> and{" "}
          <strong>SEA-LION</strong> (AI Singapore). When you use one of these features, the text
          it needs (for example your message, a journal entry or recent check-ins) is sent to one of
          them to produce the answer.
        </p>
        <p>
          If you're struggling and have notifications on, a scheduled check may use your recent
          check-ins and readings to send you a supportive message.
        </p>
        <p>
          If you connect your own AI model in Settings, these features use that service instead,
          under its own terms. Your key is stored encrypted and is never shown again in full.
        </p>
      </>
    ),
  },
  {
    id: "health-data",
    title: "Health data",
    icon: HeartPulse,
    body: (
      <>
        <p>Both health connections are optional, and you can use either, both or neither.</p>
        <h3 className="pt-1 font-semibold text-foreground">Google Health</h3>
        <p>
          Connecting Google Health is optional. With your permission we read daily{" "}
          <strong>resting heart rate, heart rate variability, blood oxygen, steps and sleep</strong>{" "}
          and save one reading per day so the Wearables page can show your trends.
        </p>
        <ul>
          <li>Those readings are used only for features you see: your Wearables history, the biometrics analysis you ask for, the coach's answers and the supportive check above.</li>
          <li>Readings reach an AI service only if you agree to it when you connect, or if you use your own AI model. On their free tiers, the shared services in section 3 may keep what they receive, and Google may use what Gemini receives to improve its products. Without your agreement and without your own model, the AI features leave these readings out.</li>
          <li>You can stop or allow AI use at any time on the Wearables page. Readings are never sold, never used for ads and never shared for any other purpose.</li>
          <li>Google's access tokens are stored encrypted.</li>
          <li>Disconnect at any time on the Wearables page: we revoke our access with Google and delete the tokens. Readings already saved stay in your history until you delete your account.</li>
        </ul>
        <p>
          Guru's use and transfer of information received from Google APIs adheres to the{" "}
          <a href={USER_DATA_POLICY} target="_blank" rel="noreferrer">Google API Services User Data Policy</a>,
          including the Limited Use requirements.
        </p>
        <h3 className="pt-1 font-semibold text-foreground">Health Connect (Android app)</h3>
        <p>
          With your permission, the Android app reads <strong>steps, sleep, resting heart rate and heart rate
          variability</strong> from Health Connect, going back two weeks at most. It reads only while you use the
          app, never in the background, and never writes anything to Health Connect. Guru saves one summary per day so
          your Progress page can show your trends next to your check-ins, mood and urges.
        </p>
        <ul>
          <li>Those readings are used only for features you see: your Progress page and history, the coach's answers, the insights you ask for and the supportive check above.</li>
          <li>Readings reach an AI service only if you agree to it when you connect, or if you use your own AI model, as with Google Health above. Without either, the AI features leave them out.</li>
          <li>Readings are sent to Guru over an encrypted connection and stored with your account. They're never sold, never used for ads, never shared with data brokers and never used for any other purpose.</li>
          <li>Disconnect at any time on the Health page: the app stops reading and the AI agreement ends. Readings already saved stay in your history until you start over or delete your account. To remove Guru's access in Android itself, turn it off in Health Connect's settings.</li>
        </ul>
      </>
    ),
  },
  {
    id: "who-can-see-it",
    title: "Who can see it",
    icon: Eye,
    body: (
      <ul>
        <li><strong>You:</strong> everything in your account.</li>
        <li><strong>Other members:</strong> only what you post in the community, shown with your display name, and whether you're online.</li>
        <li><strong>Supporters:</strong> only what you choose to share with them.</li>
        <li><strong>The app's administrators:</strong> account statistics and short logs of AI requests, used to fix problems and keep people safe. They don't browse journals or chats.</li>
      </ul>
    ),
  },
  {
    id: "storage-security",
    title: "Where it's stored and how it's protected",
    icon: ServerCog,
    body: (
      <ul>
        <li>The database runs on Neon and the app on Vercel, both in Singapore.</li>
        <li>All traffic uses HTTPS. Passwords are hashed and Google tokens and AI keys are encrypted.</li>
        <li>Every request is checked so that one account can never read or change another's data.</li>
        <li>Notifications to your browser are encrypted so only your browser can read them. Notifications to the app pass through Expo's push service and then Google's Firebase Cloud Messaging, which see their text. Discreet notifications, on unless you turn them off, replace that text with a neutral line.</li>
        <li>The app lock uses your phone's own fingerprint, face or screen lock. Guru only learns whether it unlocked, never the fingerprint, face or code.</li>
      </ul>
    ),
  },
  {
    id: "keeping-deleting",
    title: "Keeping and deleting your data",
    icon: Trash2,
    body: (
      <>
        <ul>
          <li>Your records stay until you delete them or your account.</li>
          <li><strong>Settings → Account → Delete my account</strong> removes your account and everything it owns. It can't be undone.</li>
          <li><strong>Settings → Account → Start over</strong> clears your recovery data and keeps the account.</li>
          <li>Housekeeping records are deleted automatically: failed sign-in records after 1 day, notification records after 30 days and expired sign-in sessions after 30 days.</li>
        </ul>
        <p>If this policy changes in a way that matters, we'll update the date above.</p>
      </>
    ),
  },
];

export default function Privacy() {
  return (
    <LegalPage
      title="Privacy policy"
      updated="24 December 2026"
      intro="What Guru stores, why, who can see it and how to delete it. Read the summary, or jump to a section below."
      summary={[
        "We store only what you enter or connect, to run the app for you.",
        "No ads, no selling data, no tracking cookies.",
        "AI features send the text they need to Groq, Google Gemini or SEA-LION.",
        "Google Health and Health Connect are optional; their readings reach the AI only if you agree or use your own model.",
        "Delete your account in Settings and everything goes with it.",
      ]}
      sections={sections}
      other={{ to: "/terms", label: "Terms of use" }}
    />
  );
}
