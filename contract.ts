import { arr, bool, int, method, obj, oneOf, opt, Session, SessionId, str, type Static } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ModelId, ProviderId, TypedProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { sniproam } from "./plugin.ts";

const CheckInput = obj({ prompt: str({ min: 1, max: 1000 }), model: ModelId, provider: ProviderId, explain: opt(bool()) });
export type CheckInput = Static<typeof CheckInput>;
const Finding = obj({
  key: str(), kind: oneOf("message", "tool"), entry: int({ min: 1 }), title: str(), step: opt(str()), nested: opt(bool()),
  parts: arr(obj({ label: oneOf("Message", "Input", "Output"), text: str(), clipped: bool() })),
  verdict: oneOf("match", "unclear"),
  explanation: opt(obj({ headline: str({ max: 110 }), reason: str({ max: 320 }), quote: str({ max: 240 }), part: oneOf("Message", "Input", "Output") })),
});
const Report = obj({
  findings: arr(Finding), entries: int({ min: 0 }), older: bool(), scanned: int({ min: 0 }), skipped: int({ min: 0 }),
  clipped: int({ min: 0 }), failed: int({ min: 0 }), explanationModel: opt(str()),
});
export type Report = Static<typeof Report>;
export const SessionCheck = sniproam.remote("check", {
  version: 2,
  params: { session: SessionId, conversation: ConversationKey },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: {},
  methods: { models: method(obj({}), arr(TypedProviderRows)), run: method(CheckInput, Report) },
  // Configure (session Editor) can initiate paid calls; transcript Read alone cannot.
  ticks: { configure: { gives: ["models", "run"] } },
});
