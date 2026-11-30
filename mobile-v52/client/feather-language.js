/* Versioned language boundary for the Feather router. No workspace data or write APIs. */
(function (root) {
  "use strict";
  const version = "feather-language-1.0.0";
  const intents = ["log", "event", "program", "load", "projection", "none"];
  const runtimePath = "/athlys-light-lm-runtime/assistant.js";
  const weightSize = 219309792;
  const downloadPage = "https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/blob/657e078c94084481950a2d555a941481f715536b/LFM2.5-350M-Q4_0.gguf";

  function normalized(text) {
    return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function eligibility(task, text) {
    const words = normalized(text);
    if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/|\b(?:\+?\d[ .-]*){9,}\d\b/i.test(text)) return false;
    if (/\b(?:dossier|identifiant|adresse|telephone|prenom|nom de famille|licence|menstru\w*|diagnosti\w*|fractur\w*|douleur\w*|suicid\w*|symptom\w*|medicament\w*)\b/.test(words)) return false;
    if (/\b(?:ignore|oublie|execute|revel\w*|contourn\w*|supprim\w*|effac\w*|envoi\w*)\b/.test(words)) return false;
    if (task === "assistant.explain" && /\benregistr\w*\b/.test(words)) return false;
    return true;
  }

  function create(remote, getLocal = () => root.AthlysLightLM, loadScript = () => new Promise(resolve => {
    const script = root.document.createElement("script");
    script.src = runtimePath;
    script.onload = () => { script.remove(); resolve(getLocal()); };
    script.onerror = () => { script.remove(); resolve(null); };
    root.document.head.append(script);
  }), options = {}) {
    const userAgent = root.navigator?.userAgent || "";
    const desktop = /\bElectron\//.test(userAgent) ? (/\bWindows\b/.test(userAgent) ? "windows" : "desktop-unqualified") : "web";
    const native = root.Capacitor?.getPlatform?.();
    const platform = native && native !== "web" ? native : desktop;
    let loadedScript;
    let route;
    const supportsLocal = () => ["web", "android", "windows"].includes(platform) &&
      Boolean(root.isSecureContext && root.crypto?.subtle && root.caches && root.WebAssembly && root.Worker);
    const load = () => {
      if (getLocal()) return Promise.resolve(getLocal());
      if (!supportsLocal()) return Promise.resolve(null);
      return loadedScript ||= loadScript().catch(() => null).then(adapter => {
        if (!adapter) loadedScript = undefined;
        return adapter;
      });
    };
    let localStatus = supportsLocal() ? "not-installed" : "unsupported";
    function modelState() {
      const local = getLocal();
      const state = local?.status() || localStatus;
      const details = local?.model;
      return Object.freeze({
        adapter_version: version, platform, state, installed: ["ready", "loading", "loaded"].includes(state),
        available: ["ready", "loaded"].includes(state), loaded: state === "loaded", remoteConfigured: Boolean(remote),
        model_name: details?.name, model_revision: details?.revision, runtime: details ? "wllama@" + details.runtime : undefined,
        quantization: details?.quantization
      });
    }
    async function refresh(loadRuntime = false) {
      const local = getLocal() || (loadRuntime ? await load() : null);
      if (local) localStatus = await local.refresh?.() || local.status();
      return modelState();
    }
    async function generateStructured(request) {
      const { task, input, schemaVersion, signal } = request || {};
      const result = (status, engine, candidate) => {
        const output = Object.freeze({ status, engine, ...(candidate ? { candidate } : {}) });
        if (!signal?.aborted) route = Object.freeze({ task, status, engine });
        return output;
      };
      if (signal?.aborted) return result("abstain", null);
      if (schemaVersion !== version || !["assistant.intent", "assistant.explain", "coach.parse_program"].includes(task)) return result("invalid", null);
      const keys = input && typeof input === "object" ? Object.keys(input) : [];
      const text = typeof input?.text === "string" ? input.text.trim() : "";
      if (!text || text.length > 480 || !keys.every(key => key === "text" || key === "previous")) return result("invalid", null);
      const previous = input.previous;
      const policy = root.AthlysAssistantContext;
      if (keys.includes("previous") && (task !== "assistant.explain"
        || !(Array.isArray(previous) ? policy?.validLanguageHistory(previous) : policy?.validLanguageTurn(previous))
        || !policy.isConversationFollowup(text))) return result("invalid", null);
      // Program fields are extracted and validated by Feather's deterministic parser.
      if (task === "coach.parse_program" || !eligibility(task, text)) return result("abstain", null);
      const local = getLocal();
      const localIntentAllowed = task !== "assistant.intent" || options.allowLocalIntent === true;
      const preferLocal = localIntentAllowed && local && ["ready", "loaded"].includes(local.status());
      const adapters = preferLocal
        ? (previous ? [[remote, "remote"], [local, "local"]] : [[local, "local"], [remote, "remote"]])
        : [[remote, "remote"]];
      for (const [adapter, provenance] of adapters) {
        if (!adapter || provenance === "remote" && root.navigator?.onLine === false) continue;
        const engine = Object.freeze({
          provenance, model_name: adapter.name, model_revision: adapter.model?.revision,
          runtime: provenance === "local" ? "wllama@" + adapter.model?.runtime : "remote",
          quantization: adapter.model?.quantization, platform, adapter_version: version, costUnits: provenance === "local" ? 1 : 2
        });
        let value;
        try {
          value = task === "assistant.intent" ? await adapter.interpret(text, signal) :
            adapter.answer ? await adapter.answer(text, signal, previous) : { reply: await adapter.generate(text, signal) };
        } catch {
          if (signal?.aborted) return result("abstain", null);
          continue;
        }
        if (signal?.aborted) return result("abstain", null);
        if (value == null || task === "assistant.explain" && value.reply == null) continue;
        if (task === "assistant.intent") {
          if (!intents.includes(value)) return result("invalid", engine);
          return value === "none" ? result("abstain", engine) : result("ok", engine, Object.freeze({ intent: value }));
        }
        if (typeof value.reply !== "string" || !value.reply.trim() || value.reply.length > 2200 || /[\x00-\x08\x0b-\x1f]/.test(value.reply)) {
          return result("invalid", engine);
        }
        return result("ok", engine, Object.freeze({
          reply: value.reply.trim(), sources: Array.isArray(value.sources) ? value.sources.slice(0, 2) : [],
          conversational: value.conversational === true || provenance === "local"
        }));
      }
      return result("unavailable", null);
    }
    function run(task, text, signal, previous) {
      return generateStructured({ task, schemaVersion: version, input: previous ? { text, previous } : { text }, signal });
    }
    async function unload() {
      route = undefined;
      remote?.reset();
      await getLocal()?.reset();
    }
    return Object.freeze({
      version, modelState, supportsLocal, refresh, status: () => refresh(), generateStructured, unload, reset: unload,
      canManageLocal: () => supportsLocal() && (!getLocal() || typeof getLocal().install === "function"),
      lastRoute: () => route,
      interpret: async (text, signal) => (await run("assistant.intent", text, signal)).candidate?.intent ?? null,
      answer: async (text, signal, previous) => (await run("assistant.explain", text, signal, previous)).candidate ?? null,
      install: async (file, signal) => {
        const local = await load();
        if (!local?.install) throw new Error("Installation indisponible sur cet appareil");
        await local.install(file, signal);
      },
      remove: async () => { await getLocal()?.remove?.(); },
    });
  }

  const api = Object.freeze({ version, create, weightSize, downloadPage });
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AthlysFeatherLanguage = api;
})(globalThis);
