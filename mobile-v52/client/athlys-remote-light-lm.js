(function (root) {
  "use strict";
  root.createAthlysRemoteLightLM = function (endpoint, publicKey, accessToken, preferredEndpoint) {
    if (!endpoint || !publicKey) return null;
    var url;
    try { url = new URL(endpoint, root.location.origin); } catch (_) { return null; }
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    var preferred = null;
    if (preferredEndpoint) {
      try {
        var candidate = new URL(preferredEndpoint, url);
        if (candidate.origin === url.origin && !candidate.username && !candidate.password
          && !candidate.search && !candidate.hash && candidate.href !== url.href) preferred = candidate;
      } catch (_) {}
    }
    var ready = false;
    var active = null;

    async function request(task, prompt, signal, previous) {
      if (active || (signal && signal.aborted)) return null;
      var policy = root.AthlysAssistantContext;
      if (!policy?.isPublicLanguage(prompt, 480)) return null;
      if (previous && (!policy.isConversationFollowup(prompt) || (Array.isArray(previous)
        ? !policy.validLanguageHistory(previous) : !policy.validLanguageTurn(previous)))) return null;
      var controller = new AbortController();
      active = controller;
      var abort = function () { controller.abort(); };
      if (signal) signal.addEventListener("abort", abort, { once: true });
      var usePreferred = task === "chat" && preferred;
      var timer = setTimeout(abort, usePreferred ? 111000 : 65000);
      try {
        var token = await accessToken();
        if (!token || controller.signal.aborted) return null;
        var payload = { task: task, prompt: prompt.trim() };
        if (task === "chat") {
          payload.format = Array.isArray(previous) ? "conversation-v2" : "conversation-v1";
          if (previous) payload.previous = previous;
        }
        function send(target = url, requestSignal = controller.signal) { return fetch(target, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: publicKey },
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
          signal: requestSignal,
          body: JSON.stringify(payload)
        }); }
        var response;
        if (usePreferred) {
          var primary = new AbortController();
          var abortPrimary = function () { primary.abort(); };
          controller.signal.addEventListener("abort", abortPrimary, { once: true });
          var primaryTimer = setTimeout(abortPrimary, 79000);
          try { response = await send(preferred, primary.signal); }
          catch (_) {}
          finally {
            clearTimeout(primaryTimer);
            controller.signal.removeEventListener("abort", abortPrimary);
          }
        }
        if (controller.signal.aborted) return null;
        if (!response || response.status === 404 || response.status === 408 || response.status === 429 || response.status >= 500) {
          response = await send();
        }
        if (response.status === 400 && payload.format === "conversation-v2" && !controller.signal.aborted) {
          payload.format = "conversation-v1";
          payload.previous = previous.at(-1);
          response = await send();
        }
        if (response.status === 400 && payload.format && !controller.signal.aborted) {
          delete payload.format;
          delete payload.previous;
          response = await send();
        }
        if (!response.ok) return null;
        var result = await response.json();
        ready = true;
        if (task === "intent") {
          return ["log","event","program","load","projection","none"].includes(result.intent) ? result.intent : null;
        }
        return typeof result.reply === "string" && result.reply.length <= 2200
          ? { reply: result.reply, sources: Array.isArray(result.sources) ? result.sources.slice(0, 2) : [], model: String(result.model || ""), conversational: result.conversational === true } : null;
      } catch (_) {
        ready = false;
        return null;
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener("abort", abort);
        if (active === controller) active = null;
      }
    }

    return Object.freeze({
      name: "Athlys Midweight LM",
      remote: true,
      status: function () { return ready ? "loaded" : "ready"; },
      answer: function (prompt, signal, previous) { return request("chat", prompt, signal, previous); },
      generate: async function (prompt, signal) { return (await request("chat", prompt, signal))?.reply ?? null; },
      interpret: function (prompt, signal) { return request("intent", prompt, signal); },
      reset: function () { if (active) active.abort(); ready = false; }
    });
  };
})(window);
