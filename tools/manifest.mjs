// The agent-manifest.json of one site. The planner and every vendor site share its shape.
export function manifest({ brand, network, frontMan, description, queries, peers = [], tools, color, aliases = [] }) {
  return {
    brand,
    networks: [{ name: network, front_man: frontMan, hocon: `./${network}.network.json`, description, tags: ["rain-date"], sample_queries: queries }],
    llm_router: { base_url: "https://api.otari.ai/api/v1", mock: false, byok_router: "https://api.otari.ai/api/v1" },
    allowed_peers: peers,
    peer_policy: {
      mode: "closed",
      deny_origins: [],
      note: peers.length ? "Calls only the vendor sites in allowed_peers." : "Local agents and page-local actions only.",
    },
    agent_mcp: {
      protocol: "nsdeploy-agent-mcp/v1", network, front_man: frontMan, available: false,
      reason: "This is a static bundle; a public MCP facade requires an application host.",
    },
    theme: { primary: color },
    linking: {
      protocol: "nsdeploy-link/v1",
      exports: [{ network, front_man: frontMan, aliases: [...new Set([network, frontMan, ...aliases])], url: network }],
      imports: [],
      link_updates: { mode: "browser-local" },
    },
    deployment: { mode: "static", self_contained_runtime: true, browser_mock: false, direct_byok: true, direct_mcp_requires_cors: true, public_mcp_facade: false },
    actions: { version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: tools },
  };
}
