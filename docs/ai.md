# AI

A school connects one AI provider. Teachers then use it inside the LMS. Students and parents do not use AI directly.

## Connect a provider

An administrator opens **School settings → AI** (`/access/ai`).

1. **Add key** on Claude, ChatGPT, Gemini or Custom provider. A custom provider is any service that accepts OpenAI-style chat requests at a public https address.
2. The server checks the key by asking the provider for its models. A refused key is not saved.
3. Choose a model. **Try this model** asks it for one real quiz question and shows the answer and the time it took. **Turn on for teachers** saves the choice.

**Backup** is a second model, from the same or another connected provider. It is asked when the first one does not answer, is too busy, refuses the key or sends an unusable answer. It is not asked when the AI declines the topic, because a second provider would see the same request. With a backup each provider gets 45 seconds.

**What teachers can use** switches each feature on or off, lists what is sent, shows the instructions AI follows and holds the school's own instructions (up to 1,000 characters), which are added to every request.

**Daily limit** stops requests for the day after a number the school sets (100 at first). The page shows requests today and this month, tokens this month and the last 20 requests with the person's name and why a failed one failed. Tests by an administrator count too. A request that never ended, such as when the server restarted, stops counting after five minutes. The provider bills the school's own account.

Adding a key needs staff mode (`TC_STAFF_ONLY=1`), and `TC_LIVE` must not be 0. The sealing key works as for the [CRM connectors](crm.md). Keys are encrypted in `<school>.ai` under `TC_HOME`, never in the database, and the page shows only the last four characters. The demo uses **sample text**, which contacts nobody. A staff server starts with AI off and never shows sample text. If its settings are wrong, the page asks the administrator to contact the team that runs the system, and the server log says which setting to check.

## What teachers can do

| Where                                      | What it does                                                                                   | What is sent                                                             |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Quiz form → **Create with AI**             | Writes 1 to 20 questions with options, the answer and a reason, from a topic, a lesson or both | Class, subject, topic, lesson text and the questions already in the form |
| Lesson form → **Draft with AI**            | Drafts the lesson text from its title                                                          | Class, subject, unit, title and the teacher's note                       |
| Quiz results → **Suggest what to reteach** | Explains the common mistakes and how to teach them again                                       | Questions and how many students chose each option. No names              |

Nothing AI writes is saved until the teacher saves the form. The server checks every question for two to six different options and one right answer, and drops the ones that fail.

## Add a feature

Each feature has its own answer format and sample text in `packages/domain/src/ai`, and its instructions in `instructions.ts`. `askAi` checks the person, counts the request, calls the chosen provider with no transaction open, then checks the answer. Provider requests live in `packages/integrations/src/ai`, one file for each provider. Add the feature name to `aiFeatures` and to the check in a new migration.

| Endpoint                                       | Use                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------ |
| GET /ai/status                                 | Whether a teacher can use AI                                             |
| GET, POST /ai/settings                         | Provider, model, backup, features, own instructions, daily limit and use |
| POST /ai/connect, /ai/models, /ai/disconnect   | Check and save a key, list models, remove a key                          |
| POST /ai/try                                   | One real question from one model, for an administrator                   |
| POST /ai/quiz, /ai/lesson, /ai/work/:id/advice | The three features                                                       |

One person can send 30 requests in ten minutes. Migration 051 adds the settings and the request log with forced row security. Only administrators read the log. Migration 085 adds the backup, the features, the school's instructions and the reason for a failure.

## Limits

- The adapters are tested with simulated providers. Try each real key once before teachers depend on it.
- Without a backup, an overloaded provider is asked once more, and after 100 seconds the teacher is asked to try later.
- Google Cloud's free trial credit does not pay for Gemini (checked 26 December 2026), so a school pays Google for a key it uses beyond the free tier.
- Google uses what is sent on Gemini's free tier to improve its products. A paid key does not have this rule. The free tier also allows few requests: 20 a day for the whole school with Gemini 3.8 Flash.
- AI can be wrong. The form asks teachers to check each answer.
- There is no AI for students. That needs a decision on consent and on what children may send to a provider.
