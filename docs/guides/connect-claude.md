# Connect Claude (MCP)

Travelog serves an MCP server at `BASE_URL/mcp` (Streamable HTTP). Claude signs in to it with OAuth 2.1:
it registers itself, sends you to Travelog's consent page, and gets a token limited to what you allow.

1. **Make Travelog reachable over https.** OAuth for MCP needs https (plain http works only on
   `localhost`). With Tailscale Funnel on the machine running Travelog:
   `tailscale funnel --bg 3000`, which serves it at `https://<machine>.<tailnet>.ts.net`.
2. **Start Travelog with that URL:** `BASE_URL=https://<machine>.<tailnet>.ts.net` and an
   `AUTH_SECRET` (`openssl rand -base64 32`). Set `ALLOWED_EMAILS` to your own email.
3. **Add the connector in Claude:** Settings → Connectors → Add custom connector, URL
   `https://<machine>.<tailnet>.ts.net/mcp`. Leave the OAuth client id and secret empty.
4. **Connect.** Claude opens Travelog's consent page. Sign in if asked, then choose **Read only** or
   **Read and change**, and tick **Also allow deleting** only if you want that. Allow.
5. Ask Claude something like "list my trips" or "enter this booking confirmation into my Korea trip".

Every change Claude makes shows up in the Trip's history as made by the agent ("Claude"). To change what
a connection may do, disconnect and connect again; the consent page asks again.

Discovery documents, for debugging: `BASE_URL/.well-known/oauth-protected-resource/mcp` and
`BASE_URL/.well-known/oauth-authorization-server/api/auth`.
