import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Button, Dialog, IconButton, ListRow, Select, separated, TextField } from "../../components/index.ts";
import {
  agentTokensQuery,
  useAgentTokenMutations,
  type AgentAccess,
  type AgentToken,
} from "../../data/account.ts";
import { CopyField } from "./CopyField.tsx";
import { Part } from "./SettingsLayout.tsx";
import { dayOf } from "./settingText.ts";
import styles from "./Settings.module.css";

const ACCESS: Record<AgentAccess, string> = {
  read: "Read only",
  write: "Read and change",
  delete: "Read, change and delete",
};

const EXPIRY = [
  { days: "30", label: "In 30 days" },
  { days: "90", label: "In 90 days" },
  { days: "365", label: "In a year" },
  { days: "", label: "Never (until revoked)" },
];

/** Where an agent connects, the steps for Claude, and Agent tokens for agents without a browser. */
export function AgentSettings({ url }: { url: string }) {
  return (
    <>
      <CopyField label="MCP URL" value={url} />
      <p className={styles.small}>
        They read your Trips, build new ones, enter bookings from confirmation emails and turn Inbox items
        into Ideas. What they change shows in a Trip's history as made by the agent.
      </p>
      <ol className={`${styles.steps} ${styles.small}`}>
        <li>
          In Claude: Settings → Connectors → Add custom connector, with this URL. Leave the OAuth fields
          empty.
        </li>
        <li>Connect, sign in to Travelog if asked, and choose Read only or Read and change.</li>
        <li>Tick Also allow deleting only if you want that. To change it later, connect again.</li>
      </ol>
      <AgentTokens url={url} />
    </>
  );
}

function AgentTokens({ url }: { url: string }) {
  const tokens = useQuery(agentTokensQuery);
  const { revoke } = useAgentTokenMutations();
  const [making, setMaking] = useState(false);
  const [revoking, setRevoking] = useState<AgentToken | null>(null);
  const list = tokens.data ?? [];
  return (
    <Part title="Agent tokens">
      <p className={styles.small}>
        For an agent on a machine without a browser, such as Claude Code or Codex on a server: it can't finish
        the sign-in above, so it sends a token instead.
      </p>
      {tokens.isError && <p className={styles.error}>Couldn't load your tokens.</p>}
      {list.length > 0 && (
        <ul className={styles.list} aria-label="Your Agent tokens">
          {list.map((token) => (
            <li key={token.id}>
              <ListRow
                title={token.name}
                meta={separated([
                  ACCESS[token.access],
                  `${token.start}…`,
                  token.lastUsedAt ? `last used ${dayOf(token.lastUsedAt)}` : "not used yet",
                  expiry(token.expiresAt),
                ])}
                trailing={
                  <IconButton
                    icon="delete"
                    label={`Revoke ${token.name}`}
                    onClick={() => setRevoking(token)}
                  />
                }
              />
            </li>
          ))}
        </ul>
      )}
      <div className={styles.actions}>
        <Button icon="add" onClick={() => setMaking(true)}>
          Make a token
        </Button>
      </div>
      {making && <MakeToken url={url} onClose={() => setMaking(false)} />}
      <Dialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title={`Revoke ${revoking?.name ?? "this token"}?`}
        actions={
          <>
            <Button onClick={() => setRevoking(null)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                if (revoking) revoke.mutate(revoking.id);
                setRevoking(null);
              }}
            >
              Revoke
            </Button>
          </>
        }
      >
        <p>The agent using it can no longer read or change your Trips. What it changed stays.</p>
      </Dialog>
    </Part>
  );
}

function expiry(expiresAt: string | null) {
  if (!expiresAt) return "never expires";
  return new Date(expiresAt) <= new Date() ? "expired" : `expires ${dayOf(expiresAt)}`;
}

/** Name, access and expiry; then the token, once, with the command that adds it to Claude Code. */
function MakeToken({ url, onClose }: { url: string; onClose: () => void }) {
  const { make } = useAgentTokenMutations();
  const [name, setName] = useState("Claude Code");
  const [access, setAccess] = useState<AgentAccess>("write");
  const [days, setDays] = useState("90");
  const made = make.data;
  const wanted = name.trim();
  // Closing while it is being made would lose the only chance to see it.
  const close = () => !make.isPending && onClose();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (wanted && !make.isPending)
      make.mutate({ name: wanted, access, expiresInDays: days ? Number(days) : null });
  };
  return (
    <Dialog
      open
      onClose={close}
      title={made ? `Token for ${made.name}` : "Make an Agent token"}
      actions={
        made ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button onClick={close} disabled={make.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="make-agent-token"
              variant="primary"
              disabled={!wanted}
              busy={make.isPending}
            >
              Make token
            </Button>
          </>
        )
      }
    >
      {made ? (
        <div className={styles.form}>
          <p>Copy it now: it isn't shown again. Anyone with it can do what you allowed.</p>
          <CopyField label="Token" value={made.token} />
          <CopyField
            label="Claude Code"
            value={`claude mcp add --transport http travelog ${url} --header "Authorization: Bearer ${made.token}"`}
          />
          <p className={styles.small}>
            Other agents: the MCP URL, with the header <code>Authorization: Bearer</code> and the token.
          </p>
        </div>
      ) : (
        <form id="make-agent-token" className={styles.form} onSubmit={submit}>
          <TextField
            label="Agent"
            hint="Its changes show under this name in the history."
            maxLength={100}
            autoComplete="off"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Select
            label="What may it do?"
            value={access}
            onChange={(event) => setAccess(event.target.value as AgentAccess)}
          >
            {Object.entries(ACCESS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select label="Expires" value={days} onChange={(event) => setDays(event.target.value)}>
            {EXPIRY.map((option) => (
              <option key={option.days} value={option.days}>
                {option.label}
              </option>
            ))}
          </Select>
        </form>
      )}
    </Dialog>
  );
}
