/* Feather Adaptive Runtime — weight-free, network-free Athlys client control plane.
 * An optional on-device language expert proposes an intent. The application owns
 * form permissions and all writes, and the existing science kernel owns calculations.
 */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) {
    root.AthlysFeatherRuntime = api;
    if (root.AthlysFeatherContract && root.AthlysFeatherContract.version !== api.version) throw new Error("FEATHER_PROTOCOL_MISMATCH");
    if (root.AthlysLocalIntelligence) root.AthlysFeather = api.createRuntime(root.AthlysLocalIntelligence);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  var VERSION = "feather-mesh-1.1.0";
  var TASKS = ["chat", "insights", "program", "rpe", "scenarios"];
  function hash(value) {
    var h = 2166136261, s = String(value || "");
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function features(text, dimension) {
    var words = String(text || "").toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]+/g) || [];
    var result = new Map();
    words.slice(0, 160).forEach(function (word) {
      var i = hash(word) % dimension;
      result.set(i, (result.get(i) || 0) + 1);
    });
    var norm = Math.sqrt(Array.from(result.values()).reduce(function (s, n) { return s + n * n; }, 0)) || 1;
    return Array.from(result, function (p) { return [p[0], p[1] / norm]; });
  }
  /* Optional, portable quantized linear inference. No model artifact is shipped.
   * Model format: {dimension, labels, weights: int8[][], scales: number[], biases: number[]}.
   * Production artifacts must be fitted and evaluated separately on approved data.
   */
  function compileIntentModel(model) {
    if (!model) return null;
    var d = Number(model.dimension), labels = model.labels;
    if (!Number.isInteger(d) || d < 16 || d > 8192 || !Array.isArray(labels)
      || !labels.length || labels.length > 32 || !Array.isArray(model.weights)
      || model.weights.length !== labels.length || !Array.isArray(model.scales)
      || !Array.isArray(model.biases) || model.scales.length !== labels.length
      || model.biases.length !== labels.length || new Set(labels).size !== labels.length
      || labels.some(function(x){return typeof x !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(x);}))
      throw new Error("FEATHER_INVALID_MODEL");
    var rows = model.weights.map(function (weights, j) {
      if (!Array.isArray(weights) || weights.length !== d
        || weights.some(function (n) { return !Number.isInteger(n) || n < -127 || n > 127; })
        || !Number.isFinite(model.scales[j]) || model.scales[j] <= 0
        || !Number.isFinite(model.biases[j])) throw new Error("FEATHER_INVALID_MODEL");
      return Int8Array.from(weights);
    });
    return { dimension: d, labels: labels.slice(), rows: rows,
      scales: model.scales.slice(), biases: model.biases.slice() };
  }
  function predictIntent(compiled, text) {
    if (!compiled) return null;
    var sparse = features(text, compiled.dimension), scores = [];
    if (!sparse.length) return null;
    for (var j = 0; j < compiled.labels.length; j++) {
      var value = compiled.biases[j], row = compiled.rows[j];
      for (var i = 0; i < sparse.length; i++) value += row[sparse[i][0]] * sparse[i][1] * compiled.scales[j];
      scores.push(value);
    }
    var best = Math.max.apply(null, scores);
    var exp = scores.map(function (score) { return Math.exp(score - best); });
    var sum = exp.reduce(function (a, b) { return a + b; }, 0);
    var index = scores.indexOf(best), confidence = exp[index] / sum;
    return { label: compiled.labels[index], confidence: confidence };
  }
  function createRuntime(legacy, options) {
    options = options || {};
    if (!legacy || typeof legacy.localAssistantReply !== "function"
      || typeof legacy.localInsights !== "function"
      || typeof legacy.parseProgramLocally !== "function"
      || typeof legacy.projectRPE !== "function"
      || typeof legacy.generateScenarios !== "function") throw new Error("FEATHER_LEGACY_CONTRACT_MISSING");
    var maxCost = Number.isFinite(options.maxCost) && options.maxCost > 0 ? options.maxCost : 4;
    var model = compileIntentModel(options.intentModel || null);
    var experts = [], last = null;
    function registerExpert(e, trustedInternal) {
      if (!e || typeof e.id !== "string" || !/^[a-z0-9_.-]{2,64}$/.test(e.id)
        || !TASKS.includes(e.task) || typeof e.execute !== "function"
        || !Number.isFinite(e.cost) || e.cost <= 0 || e.cost > 100
        || experts.some(function (x) { return x.id === e.id; })
        || ((e.task === "rpe" || e.task === "scenarios") && trustedInternal !== true))
        throw new Error("FEATHER_INVALID_EXPERT");
      var entry = { id: e.id, task: e.task, cost: e.cost,
        priority: Number.isFinite(e.priority) ? e.priority : 0,
        supports: typeof e.supports === "function" ? e.supports : function(){return true;},
        execute: e.execute };
      experts.push(entry);
    }
    registerExpert({id:"athlys.local.chat",task:"chat",cost:1,execute:function (x) {return legacy.localAssistantReply(x.prompt,x.context);}});
    registerExpert({id:"athlys.local.insights",task:"insights",cost:1,execute:function (x) {return legacy.localInsights(x.context);}});
    registerExpert({id:"athlys.local.program",task:"program",cost:2,execute:function (x) {return legacy.parseProgramLocally(x.source,x.options);}});
    registerExpert({id:"athlys.science.rpe",task:"rpe",cost:1,execute:function (x) {return legacy.projectRPE(x);}},true);
    registerExpert({id:"athlys.science.scenarios",task:"scenarios",cost:2,execute:function (x) {return legacy.generateScenarios(x);}},true);
    function run(task, input) {
      if (!TASKS.includes(task)) throw new Error("FEATHER_UNSUPPORTED_TASK");
      input = input || {};
      var prediction = task === "chat" ? predictIntent(model, input.prompt) : null;
      // Single-pass expert selection keeps routing deterministic without sorting or allocating candidates.
      var selected = null;
      for (var k = 0; k < experts.length; k++) {
        var candidate = experts[k];
        if (candidate.task !== task || candidate.cost > maxCost
          || !candidate.supports(input, prediction)) continue;
        if (!selected || candidate.priority > selected.priority
          || (candidate.priority === selected.priority && (candidate.cost < selected.cost
          || (candidate.cost === selected.cost && candidate.id.localeCompare(selected.id) < 0)))) {
          selected = candidate;
        }
      }
      if (!selected) throw new Error("FEATHER_NO_EXPERT_AVAILABLE");
      /* Metadata contains no input text, athlete identifiers or measurements. */
      last = Object.freeze({version:VERSION, task:task, expert:selected.id,
        costUnits:selected.cost, intent:prediction && prediction.confidence >= 0.8 ? prediction.label : null});
      return selected.execute(input, prediction);
    }
    // Compact, non-prescriptive microcycle projection over the existing RPE engine.
    // Accepts ISO calendar dates (UTC day keys), never invents missing load estimates.
    function previewMicrocycle(input) {
      input = input || {};
      var sessions = input.sessions;
      if (!Array.isArray(sessions) || sessions.length < 1 || sessions.length > 32)
        throw new Error("FEATHER_INVALID_MICROCYCLE");
      var athlete = input.athlete || {}, history = Array.isArray(athlete.history) ? athlete.history : [];
      var days = Object.create(null), rows = [], complete = true;
      function dayKey(session) {
        var d = session.date || session.session_date;
        if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)
          || !Number.isFinite(Date.parse(d))
          || new Date(d + "T00:00:00Z").toISOString().slice(0, 10) !== d)
          throw new Error("FEATHER_INVALID_MICROCYCLE");
        return d;
      }
      sessions.forEach(function (session, index) {
        if (!session || typeof session !== "object") throw new Error("FEATHER_INVALID_MICROCYCLE");
        var day = dayKey(session);
        var p = legacy.projectRPE({
          plannedRpe: session.planned_rpe !== undefined ? session.planned_rpe : session.intensity,
          durationMinutes: session.duration_minutes, sport: athlete.sport || session.discipline || "",
          sessionType: session.session_type || "training", history: history,
          programSessions: input.programSessions || [], now: input.now
        });
        if (!days[day]) days[day] = { date: day, sessionCount: 0, plannedLoadAU: 0, projectedLoadAU: 0, complete: true };
        var aggregate = days[day];
        aggregate.sessionCount++;
        if (p.plannedLoadAU === null || p.projectedLoadAU === null) {
          complete = false; aggregate.complete = false;
        } else {
          aggregate.plannedLoadAU += p.plannedLoadAU;
          aggregate.projectedLoadAU += p.projectedLoadAU;
        }
        rows.push({
          date: day, sequence_number: session.sequence_number || index + 1,
          title: session.title || "Séance " + (index + 1),
          status: p.status, confidence: p.confidence, sampleCount: p.sampleCount,
          plannedLoadAU: p.plannedLoadAU, projectedLoadAU: p.projectedLoadAU,
          projectedRpe: p.projectedRpe, projectedRpeInterval: p.projectedRpeInterval
        });
      });
      var timeline = Object.keys(days).sort().map(function (key) {
        var day = days[key];
        if (!day.complete) { day.plannedLoadAU = null; day.projectedLoadAU = null; }
        else {
          day.plannedLoadAU = Math.round(day.plannedLoadAU * 100) / 100;
          day.projectedLoadAU = Math.round(day.projectedLoadAU * 100) / 100;
        }
        return day;
      });
      var total = complete ? {
        plannedLoadAU: Math.round(timeline.reduce(function (n, d) { return n + d.plannedLoadAU; }, 0) * 100) / 100,
        projectedLoadAU: Math.round(timeline.reduce(function (n, d) { return n + d.projectedLoadAU; }, 0) * 100) / 100
      } : {plannedLoadAU: null, projectedLoadAU: null};
      var variants = legacy.generateScenarios({
        sessions: sessions, athlete: athlete,
        programSessions: input.programSessions || [], now: input.now
      }).map(function (x) {
        return { id: x.id, label: x.label, status: x.status,
          projectedLoadBeforeAU: x.projectedLoadBeforeAU,
          projectedLoadAfterAU: x.projectedLoadAfterAU,
          projectedLoadDeltaAU: x.projectedLoadDeltaAU,
          blockers: x.blockers, warnings: x.warnings,
          requires_coach_approval: x.requires_coach_approval };
      });
      return { status: complete ? "ready" : "partial", sessions: rows, days: timeline,
        totals: total, scenarios: variants, requires_coach_approval: true };
    }
    async function interpret(prompt, classify, signal) {
      var q = legacy.normalizeText(prompt);
      if (!q || q.length > 480
        || /\b(?:ne|pas|jamais|aucun\w*|supprime\w*|efface\w*|annule\w*|envoi\w*|envoie\w*|diagnosti\w*|douleur\w*|ignore|oublie|revel\w*)\b/.test(q)
        || /\b(?:laisse tomber|si je (?:dis|confirme)|sans (?:la|le) (?:modifier|changer)|selon ses instructions)\b/.test(q)) return null;
      var effort = legacy.parseEffort(q);
      var hasEffort = effort.rpe !== null || effort.rpeRange !== null;
      var intent;
      if ((/\b(?:note|consigne|enregistre|ajoute)\b/.test(q) || /^garde une trace\b/.test(q))
        && /\b(?:journal|realise|realisee|fait|faite|termine|terminee|hier|footing)\b/.test(q)) intent = "log";
      else if ((/\b(?:planifie|ajoute|cree|reserve)\b/.test(q) || /\bprogramme (?:moi|un|une)\b/.test(q))
        && /\b(?:agenda|calendrier|demain|creneau|rendez vous)\b/.test(q)) intent = "event";
      else if (/\b(?:cree|prepare|structure|ouvre)\b.*\bprogramme\b/.test(q)) intent = "program";
      else if (/\b(?:projette|projection|estime|estimation|prevois)\b/.test(q) && /\b(?:rpe|effort|ressenti)\b/.test(q)) intent = "projection";
      else if (/\b(?:convertis|convertir)\b/.test(q) || (/\b(?:charge|combien|calcul|calcule|session rpe)\b/.test(q) && (effort.durationMinutes !== null || hasEffort))) intent = "load";
      else if (typeof classify === "function"
        && !/\b(?:explique|expliquer|definis|definir|pourquoi|comment|que signifie|qu est ce|quelle difference)\b/.test(q)
        && /\b(?:peux|pourrais|voudrais|aide|souhaite|mets|garde|garder|reserve)\b/.test(q)
        && /\b(?:seance|footing|journal|programme|agenda|creneau|rpe|effort)\b/.test(q)) {
        intent = await classify(prompt, signal);
      }
      if (signal && signal.aborted || ["log", "event", "program", "load", "projection"].indexOf(intent) < 0) return null;
      return { intent: intent, effort: effort, date: legacy.extractPlannedDate(q) };
    }
    return Object.freeze({
      version: VERSION, run: run, interpret: interpret, sessionLoad: legacy.sessionLoad, registerExpert: function(expert) { return registerExpert(expert, false); },
      // Batch returns ordered results even when an expert is asynchronous, with no new model dependency.
      runBatch: function(requests) {
        if (!Array.isArray(requests) || !requests.length || requests.length > 32
          || requests.some(function (x) { return !x || typeof x !== "object" || !TASKS.includes(x.task); }))
          throw new Error("FEATHER_INVALID_BATCH");
        return Promise.all(requests.map(function (x) { return run(x.task, x.input); }));
      },
      previewMicrocycle: previewMicrocycle,
      lastRoute: function(){return last;},
      // Publicly displayable rationale contains no athlete data, raw prompt or health metrics.
      explainLastRoute: function(){
        if(!last)return null;
        return Object.freeze({
          protocol:last.version,task:last.task,expert:last.expert,
          estimatedCostUnits:last.costUnits,
          rationale:"Routage déterministe selon disponibilité, priorité puis coût.",
          coachApprovalRequired:last.task==="rpe"||last.task==="scenarios",
          isMedicalDecision:false
        });
      },
      chat: function(prompt,context){return run("chat",{prompt:prompt,context:context});},
      insights: function(context){return run("insights",{context:context});},
      parseProgram: function(source,options){return run("program",{source:source,options:options});},
      projectRPE: function(x){return run("rpe",x);},
      generateScenarios: function(x){return run("scenarios",x);}
    });
  }
  return Object.freeze({ version:VERSION, createRuntime:createRuntime, compileIntentModel:compileIntentModel, predictIntent:predictIntent });
});
