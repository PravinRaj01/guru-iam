# guru. - AI-Powered Recovery Companion

> 🏆 **Commit To Change Hackathon Entry** | Health, Fitness & Wellness Track + Best Use of Opik

An AI-powered sobriety tracking and mental wellness application that helps users build sustainable recovery habits through intelligent coaching, mood tracking, and community support.

🔗 **Live App**: [https://guru-iam.vercel.app/](https://guru-iam.vercel.app/)

Guru was called "I Am Sober" until December 2026.

---

## 🎯 Problem Statement

Addiction recovery is a challenging journey that requires consistent support, self-awareness, and accountability. Traditional recovery apps offer basic tracking but lack:

- **Personalized AI guidance** that adapts to individual patterns
- **Proactive interventions** when users show signs of struggle
- **Holistic wellness integration** connecting mental and physical health data
- **Real-time observability** to ensure AI interactions are safe and effective

## 💡 Solution

'guru.' is a fully agentic AI recovery companion that:

1. **Tracks sobriety** with gamification (XP, levels, streaks, achievements)
2. **Provides 24/7 AI coaching** using a ReAct (Reasoning + Acting) agent architecture
3. **Detects mood patterns** and triggers through journal sentiment analysis
4. **Offers proactive interventions** based on behavioral signals
5. **Integrates wearable data** for holistic health monitoring
6. **Ensures AI safety** with crisis detection and escalation protocols

---

## 🤖 AI Agent Architecture

The AI coach runs in the FastAPI backend at `POST /api/v1/ai/chat` ([`backend/app/api/routers/coach.py`](backend/app/api/routers/coach.py)). The page sends only the new message. The server loads the conversation's last 10 messages itself, runs four layers, and saves both turns in one transaction.

```mermaid
flowchart TD
    M["User message"] --> S{"Layer 0: crisis phrase?"}
    S -->|"yes"| E["Escalate: log an intervention, take the support route"]
    S -->|"no"| P{"Action waiting for a yes, and the message is a plain yes?"}
    P -->|"yes"| C["Run the confirmed action, a model only words the reply"]
    P -->|"no"| R["Layer 1: router picks data, action, support, chat or all"]
    E --> A["Layers 2 and 3: reply in the user's language, using the route's tools"]
    R --> A
    A --> O["Crisis lines added when needed, both turns saved"]
    C --> O
```

| Layer | What it does | Why |
|-------|--------------|-----|
| **0. Safety** | Matches crisis phrases in English, Malay and Tamil. A match skips the router, logs one `ai_interventions` row and puts checked crisis lines under the reply. | It needs no model, so a crisis gets the lines even when no AI provider is set up. |
| **1. Router** | A small model labels the message data, action, support, chat or all. When one route's keywords clearly match, the keywords decide and no model is called; they also take over when the model fails. | Each route offers only the tools it needs (data 9, action 13, support 5, chat none), which keeps prompts small. |
| **2. Language** | A Malay or Tamil profile setting wins. Otherwise Tamil script, or whole-word Malay or Tanglish keywords, decide. Tamil typed in Latin letters gets a Tanglish reply, not Tamil script. | Malay and Tamil go to SEA-LION, which is trained on Southeast Asian languages. |
| **3. Agent** | Chat turns make one call with no tools. Other routes run a tool loop: at most 4 steps, repeated calls cached, a tool that fails twice switched off, then one call without tools for the reply. | Cost and time stay bounded inside Vercel's 60 s limit. |

### Models

Each chain is a setting, tried in order. A model that errors, times out or reaches its free-tier limit hands the request to the next one. If every model fails, the reply is built in code: the tool results, coping steps on a support turn, or a line saying what couldn't be done.

The free tiers are shared by everyone using the app. Groq allows 100 requests a day and 8,000 tokens a minute per model, and Gemini 3.5 Flash Lite 15 requests a minute (their own limits, seen 2026-12-17). A coach question about the user's data takes two gpt-oss-120b requests, so after about 50 of those in a day the coach answers on gpt-oss-20b and then Gemini, which in the evals took 8 to 9 s a turn instead of about 2 s. Anyone can avoid the shared limits with their own model (Settings → AI model).

| Use | Setting | Default chain |
|-----|---------|---------------|
| Router | `AI_CHAIN_ROUTER` | Groq gpt-oss-20b → Gemini 3.5 Flash Lite → keyword heuristic |
| Tools, English | `AI_CHAIN_TOOLS_EN` | Groq gpt-oss-120b → Groq gpt-oss-20b → Gemini 3.5 Flash Lite |
| Chat, English | `AI_CHAIN_CHAT_EN` | Groq gpt-oss-20b → Gemini 3.5 Flash Lite |
| Tools, Malay and Tamil | `AI_CHAIN_TOOLS_REGIONAL` | Qwen SEA-LION v4.5 27B → Groq gpt-oss-120b → Gemini 3.5 Flash Lite |
| Chat, Malay and Tamil | `AI_CHAIN_CHAT_REGIONAL` | Qwen SEA-LION v4.5 27B → Gemma SEA-LION v4 27B → Gemini 3.5 Flash Lite |

The keys are `GROQ_API_KEY`, `GOOGLE_API_KEY` and `SEALION_API_KEY`. The full list of chains, including the ones for the smaller AI features, is in [`AI_PLAN.md`](AI_PLAN.md) §7.

### 25 Agent Tools

| Kind | Tools | How they behave |
|------|-------|-----------------|
| **Read (10)** | `get_user_progress`, `get_recent_moods`, `get_active_goals`, `get_recent_journal_entries`, `get_biometric_data`, `get_conversation_context`, `analyze_mood_trend`, `fetch_wearable_insights`, `summarize_weekly_progress`, `generate_relapse_prevention_plan` | Read only the signed-in user's rows. |
| **Write (7)** | `create_goal`, `create_check_in`, `create_journal_entry`, `complete_goal`, `log_coping_activity`, `update_goal`, `edit_journal_entry` | Use the same services as the app's pages, so achievements are awarded the same way. An edit runs straight away only when the user wrote the new text. |
| **Delete (2)** | `delete_goal`, `delete_journal_entry` | Never run on the first turn (see below). |
| **Support (5)** | `suggest_coping_activity`, `create_action_plan`, `escalate_crisis`, `log_intervention`, `get_community_support_matches` | Peer matches only suggest people who already post in the community under a pseudonym. |
| **Other (1)** | `schedule_reminder` | Says that reminders can't be set from chat yet. |

### Safety Features

- **Crisis lines:** Befrienders KL (24 hours), Talian HEAL, 999 in Malaysia, 988 in the US and findahelpline.com elsewhere. The app adds the numbers; the model is told never to write numbers itself.
- **Confirmation on the server:** a delete, or an edit whose new text the user didn't write, is saved as a pending action on the coach's reply. Only a plain yes on the next message runs it, and the server first checks again that the item belongs to the user. If the coach asked about that exact item in its own words, the user's yes counts as the confirmation.
- **Ownership:** every tool filters on the signed-in user, so chat can't read or change anyone else's rows.
- **Input and output:** messages are cleaned before use, emails and phone numbers are removed before any model call, and tool names or traces are stripped from replies.
- **Limits:** 10 messages a minute and 200 a day per user.

---

## 🔔 Proactive Intervention System

4 scheduled cron jobs run 24/7 to provide proactive support:

| Job | Schedule | Purpose |
|-----|----------|---------|
| Daily Reminder | Hourly (timezone-aware) | Morning motivation |
| Weekly Report | Daily 10 AM UTC | Progress summary |
| Milestone Alert | Daily 6 AM UTC | Celebrate 1/7/30/90/365 days |
| **Proactive AI Check** | Every 4 hours | Adaptive risk detection |

### Adaptive Risk Signals

- Missed check-ins (2+ days)
- Declining mood trend
- High urge intensity (≥7)
- Recent relapse (30 days)
- Multiple relapses (90 days) → **CRITICAL**
- Journal sentiment decline
- Poor sleep / High stress from wearables

---

## 📊 Opik Integration for Observability

### What We Track

Every AI interaction is logged to the `ai_observability_logs` table with:

| Metric | Description |
|--------|-------------|
| `function_name` | Which AI function was called |
| `model_used` | `provider:model` that answered, for example `groq:openai/gpt-oss-120b` |
| `fallback_from` | Models that failed before the one that answered |
| `input_tokens` / `output_tokens` | Token usage for cost analysis |
| `response_time_ms` | Latency monitoring |
| `intervention_triggered` | Whether proactive support was activated |
| `intervention_type` | Type of intervention (crisis, pattern, relapse, sentiment, etc.) |
| `tools_called` | JSON array of tools the agent selected |
| `router_category` | Intent classification (data/action/support/chat/all) |
| `router_heuristic` | What the keyword heuristic would have chosen, to spot router mistakes |
| `error_message` | Error tracking for debugging |

### Observability Dashboard

The `/ai-observability` page provides:

- **Real-time metrics**: Response times, success rates, token usage
- **Agent performance**: Tool selection accuracy, multi-step reasoning patterns
- **Safety monitoring**: Crisis escalation tracking, intervention effectiveness
- **Cost analysis**: Token consumption trends by function and model
- **Intervention analytics**: Types breakdown (critical_outreach, recent_relapse, etc.)

### Evaluation Criteria Alignment

| Opik Criterion | Our Implementation |
|----------------|-------------------|
| Experiment tracking | All AI calls logged with timestamps, models, and parameters |
| Model performance | Response time, token usage, error rates tracked |
| Data-driven insights | Dashboard shows patterns, allows filtering by date/function |
| Safety evaluation | Crisis detection rates, false positive tracking |

---

## ✨ Features

### Core Recovery Tools

- **Sobriety Counter**: Real-time tracking with persistent storage
- **Daily Check-ins**: Mood, urge intensity, and notes logging
- **Goal Setting**: AI-suggested goals with progress tracking
- **Journal**: Private entries with AI sentiment analysis
- **Achievements**: Gamified milestones with XP and levels

### AI-Powered Features

- **24/7 AI Coach**: Conversational agent with tool-augmented reasoning
- **Mood Pattern Detection**: Automated trend analysis
- **Trigger Detection**: AI analysis of journal entries
- **Personalized Coping Strategies**: Context-aware recommendations
- **Guided Meditations**: AI-generated relaxation scripts
- **Proactive Interventions**: Outreach based on behavioral signals

### Community & Support

- **Anonymous Milestone Sharing**: Celebrate achievements safely
- **Reactions & Comments**: Peer support system
- **Online Member Count**: Real-time community presence

### Health Integration

- **Wearable Data**: Fitbit integration for biometrics
- **Sleep Analysis**: Sleep quality correlation with mood
- **Stress Monitoring**: Heart rate variability tracking

---

## 🛠 Tech Stack

| Layer | Technology |
|-------|------------|
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui |
| **State** | TanStack React Query |
| **Backend** | Supabase (PostgreSQL, Auth, Edge Functions, Storage, Cron) |
| **AI Models** | Groq (gpt-oss-20b and 120b, Whisper), Gemini 3.5 Flash Lite, SEA-LION (Qwen v4.5 and Gemma v4) |
| **Push** | Web Push API with VAPID, Service Workers |
| **Charts** | Recharts, Chart.js |
| **PWA** | Vite PWA Plugin with offline support |
| **i18n** | Custom context with English, Malay, Tamil |

---

## 📂 23 Edge Functions

- **AI Coach**: `chat-with-ai`, kept for reference; the coach now runs in the API at `POST /api/v1/ai/chat`
- **Proactive**: `proactive-check`, `proactive-check-scheduled`
- **Notifications**: `send-daily-reminder`, `send-weekly-report`, `send-milestone-alert`, `send-push-notification`
- **Analysis**: `analyze-journal-sentiment`, `detect-mood-patterns`, `detect-triggers`, `analyze-biometrics`
- **Generation**: `generate-meditation`, `generate-motivation`, `suggest-coping-strategies`, `suggest-recovery-goals`
- **Integrations**: `fitbit-auth`, `transcribe-audio`, `moderate-content`
- **Admin**: `check-admin-status`, `check-ownership`, `reset-user-data`

---

## 📁 Project Structure

```
src/
├── components/          # Reusable UI components
│   ├── ui/             # shadcn/ui primitives
│   ├── chatbot/        # AI coach interface
│   ├── community/      # Social features
│   └── coping/         # Wellness tools
├── pages/              # Route components
│   ├── AIObservability.tsx  # Opik-style dashboard
│   └── ...
├── hooks/              # Custom React hooks
├── contexts/           # React contexts (Language, Background)
└── integrations/       # Supabase client

supabase/
├── functions/          # Edge functions
│   ├── chat-with-ai/   # the old coach, kept for reference
│   ├── proactive-check/# Intervention engine
│   └── ...
└── migrations/         # Database schema
```

---

## 🚀 Getting Started

### Prerequisites

- Node.js 18+
- npm or bun

### Local Development

```bash
# Clone the repository
git clone https://github.com/PravinRaj01/guru-iam.git
cd guru-iam

# Install dependencies
npm install

# Start dev server
npm run dev

# Open http://localhost:8080
```

---

## 🏆 Hackathon Submission

### Tracks

- ✅ **Health, Fitness & Wellness**: AI-powered recovery and mental wellness support
- ✅ **Best Use of Opik**: Comprehensive observability for AI agent evaluation

### Judging Criteria Alignment

| Criterion | How We Address It |
|-----------|------------------|
| **Functionality** | Fully working app with auth, data persistence, real-time features |
| **Real-world relevance** | Addresses genuine need in addiction recovery space (21M Americans) |
| **Use of LLMs/Agents** | ReAct architecture with 6-model router, 20 autonomous tools, multi-step reasoning |
| **Evaluation & Observability** | Full logging of AI interactions, metrics dashboard, safety tracking |
| **Goal Alignment** | Directly supports mental health, recovery, and wellness goals |
| **Safety & Responsibility** | Crisis detection, hotline escalation, appropriate caveats, no medical claims |

---

## 👥 Team

- **PRAVIN RAJ** - Team Lead
- **Lakxmita Pannirchelven** - Team Member

---

## 📄 License

MIT License - See [LICENSE](LICENSE) for details.

---

*Because for the battles no one talks about, you shouldn't have to fight alone*
