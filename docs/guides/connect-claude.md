# Connect Claude or another agent (MCP)

Travelog serves an MCP server at `BASE_URL/mcp` (Streamable HTTP). An agent connects in one of two ways:

- **Sign in (OAuth 2.1):** the agent registers itself, opens Travelog's consent page in a browser, and
  gets a token limited to what you allow there. Best where the agent runs on a machine with a browser:
  claude.ai, Claude Desktop, Claude Code, Codex, Cursor and T3 Code on your laptop.
- **Agent token:** you make a token in Travelog's Settings and give it to the agent as a header. For an
  agent on a machine without a browser, such as Claude Code, Codex or T3 Code on a server you reach
  over SSH or Tailscale. Every MCP client can send a header.

Either way, every change the agent makes shows up in the Trip's history under its name, and it may only
read, read and change, or also delete, as you chose. Both stop working when your email is taken off
`ALLOWED_EMAILS`.

## First: make Travelog reachable over https

OAuth for MCP needs https (plain http works only on `localhost`); Agent tokens need the same address.

1. With Tailscale on the machine running Travelog: `tailscale serve --bg 3000` (your tailnet only), or
   `tailscale funnel --bg 3000` if claude.ai has to reach it, which serves it at
   `https://<machine>.<tailnet>.ts.net`.
2. Start Travelog with that URL: `BASE_URL=https://<machine>.<tailnet>.ts.net` and an `AUTH_SECRET`
   (`openssl rand -base64 32`). Set `ALLOWED_EMAILS` to your own email.

Below, `https://travelog.example.ts.net/mcp` stands for your `BASE_URL/mcp`; Settings → Agents shows it.

## Sign in (OAuth)

Choose **Read only** or **Read and change** on the consent page, and tick **Also allow deleting** only if you
want that. To change it later, disconnect and connect again.

- **claude.ai and Claude Desktop:** Settings → Connectors → Add custom connector, URL
  `https://travelog.example.ts.net/mcp`. Leave the OAuth client id and secret empty. Connect.
- **Claude Code:** `claude mcp add --transport http travelog https://travelog.example.ts.net/mcp`, then
  `/mcp` in Claude Code → travelog → Authenticate.
- **Codex:** `codex mcp add travelog --url https://travelog.example.ts.net/mcp`, then
  `codex mcp login travelog`.
- **Cursor, VS Code, T3 Code:** add an HTTP MCP server with the URL; they start the sign-in themselves.

These clients register a redirect to `http://127.0.0.1:<port>/callback` (or their own app scheme) and
Travelog accepts that. **If the agent runs on another machine**, the browser on your laptop or phone lands
on that address after you allow, and the page doesn't load: the agent's listener is on the other machine.
Copy the whole address from the browser's address bar and paste it where the agent asks for it (T3 Code
offers this), or forward the port first (`ssh -L <port>:127.0.0.1:<port> server`). Simpler: use an Agent
token.

## Agent token (no browser on the agent's machine)

1. In Travelog: **Settings → Agents → Make a token.** Name it after the agent (the name shows in the
   history), choose what it may do and when it expires. Copy the token (`tlg_…`): it is shown once.
2. Give it to the agent as the header `Authorization: Bearer tlg_…`:

**Claude Code** (the token dialog has this command ready to copy):

```sh
claude mcp add --transport http travelog https://travelog.example.ts.net/mcp \
  --header "Authorization: Bearer tlg_…"
```

Add `--scope user` to have it in every project.

**Codex**, in `~/.codex/config.toml`, with the token in an environment variable:

```toml
[mcp_servers.travelog]
url = "https://travelog.example.ts.net/mcp"
bearer_token_env_var = "TRAVELOG_TOKEN"
```

**T3 Code:** add an MCP server with the URL and the header `Authorization: Bearer tlg_…`. An agent in T3
Code can do it for you; it asks for the token in a private card, so it doesn't land in the chat.

**Any other client** (Cursor, Claude Desktop through a bridge, your own scripts), e.g. `mcp.json`:

```json
{
  "mcpServers": {
    "travelog": {
      "url": "https://travelog.example.ts.net/mcp",
      "headers": { "Authorization": "Bearer tlg_…" }
    }
  }
}
```

To check a token from the shell:

```sh
curl -s https://travelog.example.ts.net/mcp \
  -H "Authorization: Bearer $TRAVELOG_TOKEN" \
  -H "content-type: application/json" -H "accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

A token works on `/mcp` only, not on the rest of the API. Settings → Agents lists your tokens with when
each was last used; revoke one there and the agent is refused at once. Travelog keeps only a hash of it.

## Then

Ask the agent something like "list my trips" or "enter this booking confirmation into my Korea trip".

Discovery documents, for debugging OAuth: `BASE_URL/.well-known/oauth-protected-resource/mcp` and
`BASE_URL/.well-known/oauth-authorization-server/api/auth`.
