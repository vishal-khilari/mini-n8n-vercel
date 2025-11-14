// api/run-workflow.js
const {
  resolveTemplates,
  resolveTemplateString,
  getPath,
} = require("../lib/template");
const { httpCall } = require("../lib/httpCall");
const { getCredential } = require("../lib/credentials");

/**
 * Minimal runner for linear/connected workflows.
 * POST body:
 * {
 *   workflow: { nodes: [...], connections: {...} },
 *   input: { ... },
 *   credentials: { openai: "sk-...", google: "..." }   // optional per-request (dev only)
 * }
 */
module.exports = async (req, res) => {
  if (req.method !== "POST")
    return res.status(405).json({ error: "Only POST allowed" });

  const { workflow, input = {}, credentials = {} } = req.body || {};

  if (!workflow || !Array.isArray(workflow.nodes)) {
    return res.status(400).json({ error: "workflow.nodes required" });
  }

  // Build adjacency map from workflow.connections (supports "main" output)
  const connections = workflow.connections || {};
  const adjacency = {};
  for (const [from, val] of Object.entries(connections)) {
    const main = val.main || [];
    adjacency[from] = main.flat().map((o) => o.node);
  }

  // Build node lookup by id or name
  const nodeByName = {};
  for (const n of workflow.nodes) {
    nodeByName[n.name || n.id] = n;
  }

  // Find start nodes (webhook nodes) else first node
  const startNodes = workflow.nodes.filter((n) =>
    (n.type || "").toLowerCase().includes("webhook")
  );
  const startNames = startNodes.length
    ? startNodes.map((n) => n.name || n.id)
    : [workflow.nodes[0].name || workflow.nodes[0].id];

  // Context shared across nodes
  const ctx = { input };

  const queue = [...startNames];
  const visited = new Set();

  async function execNode(nodeNameOrId) {
    const key = nodeNameOrId;
    if (visited.has(key)) return;
    visited.add(key);
    const node = nodeByName[key];
    if (!node) return;

    const type = (node.type || "").toLowerCase();
    // WEBHOOK node: simply attach input to ctx
    if (type.includes("webhook")) {
      ctx[node.name || node.id] = { received: input };
    }
    // AI node: handle basic OpenAI or Google Gemini calls depending on credentials/provider
    else if (
      type.includes("langchain") ||
      node.name?.toLowerCase().includes("ai") ||
      type.includes("ai") ||
      node.type?.toLowerCase().includes("lmchat")
    ) {
      const params = node.parameters || {};
      const credRef = node.credentials || params.credentials || {};
      const secret = await getCredential(credRef, credentials);
      if (!secret) {
        return res
          .status(500)
          .json({
            error: `Missing credential for node ${node.name || node.id}`,
          });
      }

      // Compose request for OpenAI Chat Completion by default
      let callCfg = null;
      // If node has provider info use it
      if (credRef.provider === "google" || credRef.provider === "gemini") {
        // NOTE: adapt to Google Generative API shape in real production
        callCfg = {
          method: "POST",
          url:
            process.env.GOOGLE_API_URL ||
            "https://generativelanguage.googleapis.com/v1beta2/models/text-bison:generate", // placeholder
          headers: {
            Authorization: `Bearer ${secret}`,
            "Content-Type": "application/json",
          },
          body: {
            prompt: resolveTemplateString(
              params.text || params.prompt || "",
              ctx
            ),
          },
        };
      } else {
        // OpenAI-style chat
        callCfg = {
          method: "POST",
          url:
            process.env.OPENAI_API_URL ||
            "https://api.openai.com/v1/chat/completions",
          headers: {
            Authorization: `Bearer ${secret}`,
            "Content-Type": "application/json",
          },
          body: {
            model: params.model || "gpt-4o-mini",
            messages: [
              {
                role: "user",
                content: resolveTemplateString(
                  params.text || params.prompt || "",
                  ctx
                ),
              },
            ],
            max_tokens: params.max_tokens || 512,
          },
        };
      }

      const resp = await httpCall(callCfg, ctx);
      ctx[node.name || node.id] = { aiResponse: resp };
    }
    // RESPOND node: return response or forward to replyWebhook
    else if (type.includes("respond") || type.includes("respondtowebhook")) {
      const params = node.parameters || {};
      // build response template (allow using previous node outputs)
      const outTemplate =
        params.responseBody ||
        params.output ||
        "{{ AI Agent.aiResponse.body }}";
      // resolve templates inside object/string
      let responseBody;
      try {
        if (typeof outTemplate === "string") {
          // convert to JSON if it looks like JSON
          const resolved = resolveTemplateString(outTemplate, ctx);
          try {
            responseBody = JSON.parse(resolved);
          } catch {
            responseBody = resolved;
          }
        } else {
          responseBody = resolveTemplates(outTemplate, ctx);
        }
      } catch (e) {
        responseBody = {
          error: "failed to build response",
          details: String(e),
        };
      }

      // optional reply webhook specified in input or node params
      const replyWebhook = (input && input.replyWebhook) || params.replyWebhook;
      if (replyWebhook) {
        try {
          await httpCall(
            {
              method: "POST",
              url: replyWebhook,
              headers: { "Content-Type": "application/json" },
              body: responseBody,
            },
            ctx
          );
        } catch (err) {
          console.error("reply webhook failed", err);
        }
      }
      return res.status(200).json({ success: true, result: responseBody });
    }
    // Generic HTTP node
    else if (node.parameters && node.parameters.providerUrl) {
      const cfg = {
        method: node.parameters.method || "POST",
        url: node.parameters.providerUrl,
        headers: node.parameters.headers || {},
        body: resolveTemplates(node.parameters.body || {}, ctx),
      };
      const rr = await httpCall(cfg, ctx);
      ctx[node.name || node.id] = rr;
    } else {
      // Unknown node: attach metadata
      ctx[node.name || node.id] = { message: "node skipped (no handler)" };
    }

    // enqueue next nodes (by node name)
    const nextList = adjacency[node.name] || adjacency[node.id] || [];
    for (const nxt of nextList) {
      if (!visited.has(nxt)) await execNode(nxt);
    }
  }

  try {
    // execute each start node (this will traverse connections)
    for (const s of startNames) await execNode(s);
    // if no respond node was encountered, return final ctx
    return res.status(200).json({ success: true, context: ctx });
  } catch (err) {
    console.error("runner error", err);
    return res.status(500).json({ error: String(err) });
  }
};
