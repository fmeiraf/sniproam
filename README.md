# SnipRoam

**Ask a question about a Pi Roam session. Jump to the evidence.**

SnipRoam adds **Check** beside the chat composer. Give it a rule in plain language, such as *“Find places where the agent said verification didn’t run.”* A decision model judges recent agent messages and tool steps. Results stay inline, and selecting one opens the evidence beside the chat.

![SnipRoam shows two findings inline and highlights the cited SQL query in an evidence pane beside the chat](docs/images/session-check.webp)

*An isolated demo session using a simulated classifier. The SQL is a preview, not a repository change.*

## Install

Tested on **Pi Roam 1.10**; requires a compatible Pi Roam installation, a configured decision model, and Editor access to the session you want to check.

In Pi Roam, open **Plugins → Add plugin** and enter:

```text
https://github.com/fmeiraf/sniproam
```

Or install from a terminal on the Pi Roam host:

```sh
pi-roam plugin install https://github.com/fmeiraf/sniproam
```

If you’re developing against a local checkout, pass its absolute directory to `pi-roam plugin install` instead. SnipRoam uses the models already configured in Pi Roam; it has no separate API-key setup. It prefers **TypeSafe Jev** when available. Other classifiers, including **Gemini Decision** through Radius, can be picked from the model menu if offered to the session.

## Run a check

1. In a coding session, click **Check** beside **Send**. This opens a separate query field; the prompt isn’t sent to the chat agent.
2. Describe what would count as a match. Pick a decision model and click **Run check**.
3. Select a finding to inspect the highlighted quote, expand the captured input or output, or jump to the original message or tool step. Unclear results are grouped separately.

| What you’re checking | Example prompt |
| --- | --- |
| An agent claim | Find messages that say tests or verification were skipped. |
| A tool input | Find SQL previews for reporting queries that lack the `business_reporting` predicate. |
| A tool output | Find tool outputs reporting that a migration failed or was skipped. |

<img src="docs/images/evidence-phone.webp" width="360" alt="Phone view showing a finding headline, why it matched, and the exact cited agent message">

*On a phone, the evidence opens in its own tab. The full captured message is one tap away.*

## What gets scanned

| | Current behavior |
| --- | --- |
| **Scope** | The current conversation only. Up to 36 evidence items from the most recent 80 committed entries. |
| **Sources** | Agent text, tool calls, and the input or output Pi Roam retained. User messages, hidden reasoning, and images are excluded. |
| **Decisions** | Match, no match, or unclear. The results show when earlier entries, items, or excerpts weren’t fully checked. |
| **Explanations** | Optional, on by default. The session’s chat model writes a headline and reason for up to eight flagged excerpts. SnipRoam only displays explanations whose quote occurs verbatim in the cited source. The quote is verified; the interpretation isn’t. |

SnipRoam doesn’t scan the codebase or Git diffs, edit files, or run tools from the excerpts. A tool input can show what was attempted, not prove the change landed. **No matches** isn’t an all-clear. There’s no saved-rule library or scheduler yet.

### Where data goes

When you run a check, the rule and selected excerpts go to the decision model’s provider. If **Explain matches** is enabled, flagged excerpts also go to the session’s chat-model provider, which can be different. Turn explanations off to use only the decision model. SnipRoam doesn’t ask for or store provider keys. Runs use Pi Roam’s local task records; the inline result stays in page memory and doesn’t add a message to the transcript.

## Development

```sh
npm test
```

The unit tests use only built-in Node modules (Node 22+). Type-checking and the integration test need the Pi Roam SDK and its companion packages. If the matching SDK version isn’t on npm, use the `node_modules` directory bundled with your Pi Roam installation (the one containing `@earendil-works/pi-roam`):

```sh
# In a fresh checkout with no node_modules directory:
ln -s /absolute/path/to/pi-roam/node_modules node_modules
npx --yes --package=typescript@6.0.3 tsc --noEmit
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/path/to/chromium npm run test:smoke
```

Use the Node runtime required by your Pi Roam release for the integration test.

The smoke test runs an isolated Pi Roam instance with simulated models and synthetic evidence. It checks the desktop and phone layouts, expandable captures, and links back to the source. No real conversation is sent to a provider by the tests.
