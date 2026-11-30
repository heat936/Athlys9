(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AthlysCopilot = api;
})(globalThis, function () {
  "use strict";

  const normalize = value => String(value ?? "").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase()
    .replace(/[^a-z0-9]+/g," ").trim();
  const blocked = /\b(?:ne|pas|jamais|supprime\w*|efface\w*|envoie\w*|revel\w*)\b/;
  const openings = /^(?:peux tu |pourrais tu )?(?:ouvre|ouvrir|va dans|affiche|montre moi la rubrique) (.+)$/;
  const sportRoutes = [
    ["schedule", /^(?:l |mon |ton )?(?:agenda|calendrier)$/],
    ["training", /^(?:le |mon |mes |l )?(?:journal(?: des seances)?|seances|entrainement|programmes)$/],
    ["performance", /^(?:l |mon |mes |les )?(?:analyses?|performance)$/],
    ["messages", /^(?:la |ma |mes )?(?:messagerie|messages|chat)$/],
    ["goals", /^(?:les |mes )?objectifs$/],
    ["profile", /^(?:le |mon )?profil$/],
    ["team", /^(?:l |mon |mes )?(?:equipe|effectif|athletes)$/]
  ];
  const clubRoutes = [
    ["people", /^(?:le |les |mon )?(?:registre(?: des membres)?|membres)$/],
    ["licenses", /^(?:les |mes )?(?:licences|dossiers de licence)$/],
    ["federation", /^(?:la )?(?:federation|ffa|federation ffa)$/],
    ["settings", /^(?:les )?parametres$/]
  ];
  const weekdays = ["dimanche","lundi","mardi","mercredi","jeudi","vendredi","samedi"];
  const weekdayPattern = /\b(dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi)(?: (dernier|prochain))?\b/g;
  const relativeDays = { "avant hier":-2, hier:-1, "aujourd hui":0, demain:1, "apres demain":2 };

  function route(text, area) {
    const q = normalize(text);
    const command = !blocked.test(q) && q.match(openings);
    if (!command) return null;
    return (area === "club" ? clubRoutes : sportRoutes).find(([, pattern]) => pattern.test(command[1]))?.[0] ?? null;
  }

  function draftKind(text) {
    const q = normalize(text).replace(/^(?:je veux|je voudrais|j aimerais) /,"");
    if (!q || q.length>480 || blocked.test(q) || /\b(?:comment|pourquoi|si je|exemple|compare|explique|calcule|estime)\b/.test(q)
      || /\b(?:programmes?|microcycle|plan d entrainement)\b/.test(q.replace(/^(?:peux tu |pourrais tu )?programme moi /,""))) return null;
    if (/^(?:peux tu |pourrais tu )?(?:planifie|reserve|programme moi|ajoute|cree)\b/.test(q)
      && /\b(?:agenda|creneau|rendez vous|seance prevue|demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/.test(q)) return "event";
    if (/^(?:peux tu |pourrais tu )?(?:note|consigne|enregistre|garde une trace|ajoute)\b/.test(q)
      && /\b(?:footing|seance|journal|course|entrainement|sortie|renforcement|musculation|gainage|hier|rpe|termine|realise)\b/.test(q)) return "log";
    return null;
  }

  function details(text, type, engine, dayOffset) {
    const raw = String(text);
    const result = {};
    const explicit = raw.match(/[«“"]([^»”"\n]{1,120})[»”"]/);
    const input = explicit ? raw.replace(explicit[0]," ") : raw;
    const q = normalize(input);
    if (explicit && explicit[1].trim()) result.title = explicit[1].trim();
    else {
      const sport = q.match(/\b(footing|endurance|fractionne|renforcement|musculation|gainage|natation|velo|marche|lancer de poids|sprint)\b/);
      if (sport) {
        const value = { fractionne:"Fractionné", velo:"Vélo" }[sport[1]] || sport[1];
        result.title = value[0].toUpperCase() + value.slice(1);
      }
    }
    const relative = [...new Set(q.match(/\b(?:avant hier|apres demain|hier|demain|aujourd hui)\b/g) || [])];
    const named = [...q.matchAll(weekdayPattern)];
    let date = engine.extractPlannedDate(input);
    if (!date && relative.length === 1 && !named.length) date = dayOffset(relativeDays[relative[0]]);
    if (!date && !relative.length && named.length === 1) {
      const [,weekday,qualifier] = named[0];
      const current = new Date(dayOffset(0)+"T00:00:00Z").getUTCDay();
      const distance = (weekdays.indexOf(weekday)-current+7)%7;
      const past = qualifier === "dernier" || (!qualifier && type === "log");
      date = dayOffset(past ? distance-7 : distance||7);
    }
    if (date) result.date = date;
    if (type === "event") {
      const times = [...input.matchAll(/\b(?:à\s*)?(\d{1,2})\s*(?:h\s*([0-5]\d)?|:([0-5]\d))(?=\s|[?,.;!]|$)/gi)];
      const clock = times.length === 1 && times[0];
      if (clock && Number(clock[1]) < 24) result.time = clock[1].padStart(2,"0") + ":" + (clock[2] || clock[3] || "00");
    } else {
      const effort = engine.parseEffort(input);
      if (effort.durationMinutes !== null) result.duration = effort.durationMinutes;
      if (effort.rpe !== null) { result.rpe = effort.rpe; result.effortHint = ""; }
      else if (effort.rpeRange) {
        result.rpe = null;
        result.effortHint = "« " + effort.effortLabel + " » indique " + effort.rpeRange.join(" à ") + "/10. Précise ton RPE.";
      }
    }
    return result;
  }

  function followup(text, pending, engine, dayOffset) {
    const q = normalize(text);
    if (!pending || !q || q.length > 180 || blocked.test(q) || String(text).includes("?")
      || /\b(?:bilan|compare|ouvre|explique|cherche|programme|affiche|quelle?|combien|confirme|enregistre|valide)\b/.test(q)) return null;
    const fields = details(text,pending.type,engine,dayOffset);
    if (!/^(?:le titre|nomme|titre|appelle|nom)\b/.test(q)) delete fields.title;
    return Object.keys(fields).length ? fields : null;
  }

  return Object.freeze({ route, draftKind, details, followup });
});
