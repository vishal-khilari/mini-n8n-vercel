// lib/template.js
// tiny resolver for templates like {{ input.text }} or {{ NodeName.aiResponse.body.choices.0.message.content }}
function getPath(obj, path) {
  if (!path) return undefined;
  const parts = path.split('.').map(p => p.trim());
  let v = obj;
  for (const p of parts) {
    if (v == null) return undefined;
    // numeric index support
    if (p.match(/^\d+$/)) v = v[Number(p)];
    else v = v[p];
  }
  return v;
}

function resolveTemplateString(str, ctx = {}) {
  if (typeof str !== 'string') return str;
  return str.replace(/\{\{([^}]+)\}\}/g, (_, path) => {
    const val = getPath(ctx, path.trim());
    if (val === undefined || val === null) return '';
    return typeof val === 'object' ? JSON.stringify(val) : String(val);
  });
}

function resolveTemplates(obj, ctx = {}) {
  if (typeof obj === 'string') return resolveTemplateString(obj, ctx);
  if (Array.isArray(obj)) return obj.map(i => resolveTemplates(i, ctx));
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const k of Object.keys(obj)) out[k] = resolveTemplates(obj[k], ctx);
    return out;
  }
  return obj;
}

module.exports = { resolveTemplateString, resolveTemplates, getPath };
