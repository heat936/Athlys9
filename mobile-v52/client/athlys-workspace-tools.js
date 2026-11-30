/* First-party, read-only assistant tools. Results are rendered on the device. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./athlys-assistant-context.js"));
  else root.AthlysWorkspaceTools = factory(root.AthlysAssistantContext);
})(globalThis, function (context) {
  "use strict";

  const limit = 5;
  const forbidden = "Ton compte n’a pas accès à cette information.";
  const unavailable = "Cette rubrique n’a pas pu être consultée. Réessaie après avoir vérifié la connexion.";
  const athleteTopics = new Set(["notes", "videos", "equipment", "performance", "quantum", "history", "scopedLoad"]);
  const ownTopics = new Set(["measurements", "weekly", "cycle", "health", "wellbeing"]);
  const normalize = value => String(value ?? "").toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const clean = (value, length = 160) => String(value ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, length);
  const number = value => value == null || value === "" || !Number.isFinite(Number(value)) ? "" : Number(value).toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  const quantity = (value, unit) => number(value) ? number(value) + (unit ? " " + clean(unit, 20) : "") : "";
  const date = value => {
    if (!value) return "";
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? new Intl.DateTimeFormat("fr-FR", {
      dateStyle: "medium", ...(String(value).length > 10 ? { timeStyle: "short" } : {})
    }).format(parsed) : "";
  };
  const join = (...parts) => parts.filter(Boolean).join(" · ");
  const entries = (title, items, more = "") => items.length
    ? title + "\n" + items.map(item => "• " + item).join("\n") + (more ? "\n" + more : "")
    : title + "\nAucun élément visible dans ce périmètre.";
  const describe = (label, value) => value ? label + " " + value : "";

  function range(question, today) {
    const iso = String(question).match(/\b\d{4}-\d{2}-\d{2}\b/g) || [];
    const valid = iso.filter(value => Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
    if (valid.length) return [valid[0], valid[1] >= valid[0] ? valid[1] : valid[0]];
    const year = normalize(question).match(/\b(?:en|annee|saison) (20\d{2})\b/);
    if (year) return [year[1] + "-01-01", year[1] + "-12-31"];
    if (/\bce mois ci\b/.test(normalize(question)) && today) return [today.slice(0, 7) + "-01", today];
    return context.dateWindow(question, today);
  }

  function wantsHistory(question) {
    return /\d{4}-\d{2}-\d{2}|\b(?:en|annee|saison) 20\d{2}\b|\b(?:depuis le debut|historique complet|ce mois ci|toutes? mes seances|tous mes records|tous mes resultats)\b/.test(normalize(question) + " " + question);
  }

  function namedSubject(question, people) {
    const q = " " + normalize(question) + " ";
    const names = (people || []).map(row => ({
      id: row.id,
      full: normalize(row.full_name || [row.first_name, row.last_name].filter(Boolean).join(" ")),
      first: normalize(row.first_name || String(row.full_name || "").split(" ")[0])
    })).filter(row => row.id && row.full);
    const full = names.filter(row => q.includes(" " + row.full + " "));
    if (full.length) return full.length === 1 ? { id: full[0].id } : { ambiguous: true };
    const match = names.filter(row => row.first && ["de", "d", "pour", "avec", "chez", "sur", "athlete", "membre", "concernant", "qui est"].some(prefix => q.includes(" " + prefix + " " + row.first + " ")));
    return match.length === 1 ? { id: match[0].id } : match.length ? { ambiguous: true } : null;
  }

  function unmatchedSubject(question) {
    if (/^(?:et\s+)?[Qq]ui\s+(?:est|c['’]est)\s+\p{Lu}[\p{L}’'-]{1,32}\s*[?!\.]*$/u.test(String(question).trim())) return true;
    const q = normalize(question);
    const name = q.match(/\b(?:records?|resultats?|objectifs?|seances?|journal|notes?|videos?|materiel|charge|rpe|agendas?|programmes?|mesures?|progression|performances?) (?:sportives? |d entrainement )?(?:de|d|pour|chez|concernant) ([a-z]+)\b/)?.[1];
    return Boolean(name && !/^(?:moi|mon|mes|ma|sa|son|ses|leur|leurs|la|le|l|les|des|du|ce|cette|ces|semaine|hier|demain|aujourd|athlys|charge|recuperation|technique|course|sprint|force|musculation|renforcement|natation|velo|perche|lancer|football|piste|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)$/.test(name));
  }

  function bounded(query, signal) {
    return signal && typeof query.abortSignal === "function" ? query.abortSignal(signal) : query;
  }

  async function rows(query, signal) {
    if (signal?.aborted) throw Error("ABORTED");
    const result = await bounded(query, signal);
    if (result.error || signal?.aborted) throw Error("READ_FAILED");
    return result;
  }

  function filterDates(query, column, window) {
    if (!column || !window) return query;
    const after = new Date(window[1] + "T00:00:00Z");
    after.setUTCDate(after.getUTCDate() + 1);
    const end = after.toISOString().slice(0, 10);
    if (column.endsWith("_at")) {
      return query.gte(column, new Date(window[0] + "T00:00:00").toISOString()).lt(column, new Date(end + "T00:00:00").toISOString());
    }
    return query.gte(column, window[0]).lt(column, end);
  }

  const athleteLists = {
    notes: ["athlete_notes", "athlete_id,category,body,created_at", "created_at", "Notes de suivi", row => join(date(row.created_at), clean(row.category), clean(row.body, 300))],
    videos: ["athlete_technique_videos", "athlete_id,title,technical_notes,created_at", "created_at", "Vidéos techniques", row => join(clean(row.title), date(row.created_at), clean(row.technical_notes, 240))],
    equipment: ["athlete_equipment", "athlete_id,label,brand,model,usage_value,usage_unit,replacement_threshold,created_at", "created_at", "Matériel", row => join(
      clean(row.label), clean(row.brand), clean(row.model), describe("Usage", quantity(row.usage_value, row.usage_unit)), describe("Seuil", quantity(row.replacement_threshold, row.usage_unit)))],
    weekly: ["athlete_weekly_reviews", "athlete_id,week_start,form_rating,note", "week_start", "Bilans hebdomadaires", row => join(date(row.week_start), describe("Forme", quantity(row.form_rating, "/5")), clean(row.note, 240))],
    wellbeing: ["athlete_checkins", "athlete_id,created_at,feeling,recovery,energy,stress,sleep_hours,pain_level,pain_area", "created_at", "Ressenti déclaré", row => join(
      date(row.created_at), describe("Forme", quantity(row.feeling, "/5")), describe("Récupération", quantity(row.recovery, "/5")),
      describe("Énergie", quantity(row.energy, "/5")), describe("Stress", quantity(row.stress, "/5")), describe("Sommeil", quantity(row.sleep_hours, "h")),
      describe("Douleur déclarée", join(quantity(row.pain_level, "/10"), clean(row.pain_area))))],
    measurements: ["athlete_measurements", "athlete_id,metric_key,value,unit,measured_at", "measured_at", "Mesures personnelles", row => join(
      measurementLabels[row.metric_key] || clean(row.metric_key), quantity(row.value, row.unit), date(row.measured_at))]
  };
  const measurementLabels = { weight_kg: "Poids", resting_hr: "FC au repos", max_hr: "FC maximale", hrv_ms: "HRV",
    vma_kmh: "VMA", ftp_watts: "FTP", vo2max: "VO₂ max", sleep_hours: "Sommeil" };

  async function athleteList(db, topic, scope, input) {
    const [table, fields, dateColumn, title, format] = athleteLists[topic];
    let query = db.from(table).select(fields, { count: "exact" }).eq("athlete_id", scope.athleteId);
    if (topic === "measurements") {
      const requested = normalize(input.question);
      const metrics = [[/\bpoids\b/, "weight_kg"], [/\bvma\b/, "vma_kmh"], [/\bvo2 ?max\b/, "vo2max"],
        [/\b(?:fc|frequence cardiaque) (?:au repos|de repos)\b/, "resting_hr"], [/\b(?:fc|frequence cardiaque) max/, "max_hr"]];
      const metric = metrics.find(([pattern]) => pattern.test(requested));
      if (metric) query = query.eq("metric_key", metric[1]);
    }
    const result = await rows(filterDates(query, dateColumn, input.window).order(dateColumn, { ascending: false }).limit(limit), input.signal);
    const visible = (result.data || []).filter(row => row.athlete_id === scope.athleteId);
    return entries(title, visible.map(format), result.count > visible.length ? result.count + " éléments dans la période. Ouvre la rubrique pour parcourir le reste." : "");
  }

  const histories = {
    logs: ["training_logs", "athlete_id,session_date,title,discipline,duration_minutes,rpe,completed", "session_date", "Journal d’entraînement",
      row => join(date(row.session_date), clean(row.title || row.discipline), quantity(row.duration_minutes, "min"), describe("RPE", quantity(row.rpe, "/10")))],
    records: ["personal_records", "athlete_id,achieved_on,discipline,metric,result_value,unit", "achieved_on", "Records",
      row => join(date(row.achieved_on), clean(row.discipline || row.metric), quantity(row.result_value, row.unit))],
    results: ["competition_results", "athlete_id,result_date,competition_name,discipline,result_value,unit", "result_date", "Résultats",
      row => join(date(row.result_date), clean(row.competition_name), clean(row.discipline), quantity(row.result_value, row.unit))],
    events: ["calendar_events", "coach_id,athlete_id,starts_at,title,discipline,notes", "starts_at", "Agenda partagé",
      row => join(date(row.starts_at), clean(row.title), clean(row.discipline), clean(row.notes, 140))],
    goals: ["athlete_goals", "athlete_id,target_date,title,status,current_value,target_value,unit", "target_date", "Objectifs",
      row => join(clean(row.title), describe("Cible", quantity(row.target_value, row.unit)), describe("Actuel", quantity(row.current_value, row.unit)), date(row.target_date))]
  };

  async function history(db, scope, input) {
    const entry = histories[input.historyTopic];
    if (!entry) return "";
    const [table, fields, dateColumn, title, format] = entry;
    const agenda = input.historyTopic === "events";
    const coachId = scope.role === "coach" ? scope.userId : scope.coachId;
    if (agenda && !coachId) return "Aucun agenda partagé lié à ce compte.";
    const base = db.from(table).select(fields, { count: "exact" });
    const scoped = agenda ? base.eq("coach_id", coachId).or("athlete_id.eq." + scope.athleteId + ",athlete_id.is.null")
      : base.eq("athlete_id", scope.athleteId);
    const upcoming = agenda && /\b(?:prochain\w*|a venir|prevu\w*)\b/.test(normalize(input.question)) && scope.today;
    let query = filterDates(scoped, dateColumn, input.window);
    if (upcoming) query = query.gte(dateColumn, new Date(scope.today + "T00:00:00").toISOString());
    const single = /\b(?:dernier|derniere|prochain|prochaine)\b/.test(normalize(input.question));
    const result = await rows(query.order(dateColumn, { ascending: Boolean(upcoming) }).limit(single ? 1 : limit), input.signal);
    const visible = (result.data || []).filter(row =>
      agenda ? row.coach_id === coachId && (row.athlete_id == null || row.athlete_id === scope.athleteId) : row.athlete_id === scope.athleteId);
    if (context.countQuestion(input.question) && Number.isInteger(result.count)) return title + " · " + number(result.count) + " élément(s) visible(s).";
    return entries(title, visible.map(format), !single && result.count > visible.length ? result.count + " éléments visibles. Précise une période plus courte pour affiner." : "");
  }

  async function scopedLoad(db, scope, input) {
    if (!input.sessionLoad || !scope.today) return unavailable;
    const today = Date.parse(scope.today);
    const previousWeek = new Date(today - 6 * 86400000).toISOString().slice(0,10);
    const window = input.window || [previousWeek,scope.today];
    const span = Date.parse(window[1]) - Date.parse(window[0]) + 86400000;
    const start = new Date(Date.parse(window[0]) - span).toISOString().slice(0,10);
    const query = db.from("training_logs").select("athlete_id,session_date,duration_minutes,rpe,completed",{count:"exact"}).eq("athlete_id",scope.athleteId);
    const result = await rows(filterDates(query,"session_date",[start,window[1]]).limit(500),input.signal);
    if (!Number.isInteger(result.count)) return unavailable;
    if (result.count > 500) return "La période contient trop de séances. Indique une période plus courte pour calculer la charge complète.";
    const logs = (result.data || []).filter(row => row.athlete_id === scope.athleteId);
    return context.appReply("load",{logs,today:scope.today,window},input.sessionLoad,input.question);
  }

  function historyTopics(question) {
    const q = normalize(question);
    if (!/\b(?:et|ainsi que|aussi)\b/.test(q)) return [];
    const topics = [
      ["logs", /\b(?:seances?|journal|entrainements? realises?)\b/],
      ["records", /\b(?:records?|meilleurs? chronos?)\b/],
      ["results", /\b(?:resultats?|competitions?)\b/],
      ["goals", /\bobjectifs?\b/],
      ["events", /\b(?:agenda|calendrier|evenements?|prochain\w* entrainement)\b/]
    ];
    return topics.filter(([, pattern]) => pattern.test(q)).map(([topic]) => "history:" + topic);
  }

  async function programDetail(db, scope, input) {
    const coachId = scope.role === "coach" ? scope.userId : scope.coachId;
    if (!coachId) return "Aucun programme partagé lié à ton compte.";
    let query = db.from("training_programs").select("id,coach_id,athlete_id,title,goal,notes,start_date,end_date").eq("coach_id", coachId);
    const target = scope.role === "athlete" ? scope.userId : scope.targetId;
    if (target) query = query.or("athlete_id.eq." + target + ",athlete_id.is.null");
    const result = await rows(query.order("created_at", { ascending: false }).limit(25), input.signal);
    const allowed = (result.data || []).filter(row => row.coach_id === coachId &&
      (!target || row.athlete_id == null || row.athlete_id === target));
    const normalized = " " + normalize(input.question) + " ";
    const named = allowed.filter(row => normalize(row.title).length >= 4 && normalized.includes(" " + normalize(row.title) + " "));
    if (named.length > 1 || !named.length && allowed.length > 1) {
      return entries("Quel programme veux-tu lire ?", (named.length ? named : allowed).slice(0, limit).map(row => clean(row.title)));
    }
    const plan = named[0] || allowed[0];
    if (!plan?.id) return "Aucun programme n’est visible dans cet espace.";
    const sessions = await rows(db.from("program_sessions").select("program_id,title,planned_date,discipline,duration_minutes,intensity,content")
      .eq("program_id", plan.id).order("sequence_number").limit(limit), input.signal);
    return join(clean(plan.title), clean(plan.goal), clean(plan.notes, 200)) + "\n" + entries("Séances du programme",
      (sessions.data || []).filter(row => row.program_id === plan.id).map(row => join(
        clean(row.title || row.discipline), date(row.planned_date), quantity(row.duration_minutes, "min"),
        describe("RPE prévu", quantity(row.intensity, "/10")), clean(row.content?.instructions, 220))));
  }

  async function profile(db, scope, input) {
    const isAthlete = scope.role === "athlete";
    const [account, details] = await Promise.all([
      rows(db.from("profiles").select("id,full_name,email,role").eq("id", scope.userId).maybeSingle(), input.signal),
      rows(isAthlete
        ? db.from("athlete_details").select("athlete_id,sport,specialty,disciplines,height_cm,stride_length_cm,share_with_coach,share_with_club,share_with_league,share_with_federation").eq("athlete_id", scope.userId).maybeSingle()
        : db.from("coach_details").select("coach_id,disciplines").eq("coach_id", scope.userId).maybeSingle(), input.signal)
    ]);
    if (account.data?.id !== scope.userId || account.data.role !== scope.role) return forbidden;
    const card = details.data;
    const d = card?.[isAthlete ? "athlete_id" : "coach_id"] === scope.userId ? card : {};
    const q = normalize(input.question);
    const prefs = scope.preferences || {};
    if (isAthlete && /\b(?:mon (?:coach|entraineur)|qui (?:me|m) (?:coache|entraine|encadre))\b/.test(q)) {
      if (!scope.coachId) return "Aucun coach n’est rattaché à ton compte.";
      const link = await rows(db.from("coach_athletes").select("coach_id,athlete_id").eq("coach_id", scope.coachId).eq("athlete_id", scope.userId).maybeSingle(), input.signal);
      if (link.data?.coach_id !== scope.coachId || link.data.athlete_id !== scope.userId) return "Aucun coach n’est rattaché à ton compte.";
      const coach = await rows(db.from("profiles").select("id,full_name").eq("id", scope.coachId).maybeSingle(), input.signal);
      return coach.data?.id === scope.coachId && coach.data.full_name ? "Coach rattaché · " + clean(coach.data.full_name) : "Le lien avec ton coach est actif.";
    }
    const lines = [
      join(clean(account.data.full_name), scope.role === "coach" ? "Coach" : "Athlète"),
      /\b(?:email|mail|coordonnees|adresse e mail|profil)\b/.test(q) ? describe("E-mail", clean(account.data.email)) : "",
      join(clean(d.sport), clean(d.specialty), clean(Array.isArray(d.disciplines) ? d.disciplines.join(", ") : "")),
      join(describe("Taille", quantity(d.height_cm, "cm")), describe("Foulée", quantity(d.stride_length_cm, "cm"))),
      isAthlete ? join(...[["coach", "coach"], ["club", "club"], ["league", "ligue"], ["federation", "fédération"]].map(([key, label]) =>
        typeof d["share_with_" + key] === "boolean" ? "Partage " + label + (d["share_with_" + key] ? " activé" : " désactivé") : "")) : "",
      /\b(?:preferences|reglages)\b/.test(q) ? join(prefs.theme ? "Thème " + (prefs.theme === "dark" ? "sombre" : "clair") : "",
        typeof prefs.reminders === "boolean" ? (prefs.reminders ? "Rappels activés" : "Rappels désactivés") : "") : ""
    ];
    return entries("Profil Athlys", lines.filter(Boolean));
  }

  async function messages(db, scope, input) {
    const isCoach = scope.role === "coach";
    const coachId = isCoach ? scope.userId : scope.coachId;
    const athleteId = isCoach ? scope.messageAthleteId : scope.userId;
    if (!coachId) return "Aucune conversation liée à un coach.";
    const inGroup = scope.activeTeam || /\b(?:groupe|equipe)\b/.test(normalize(input.question));
    if (inGroup && !scope.teamId) return "Ouvre un groupe dans Messagerie pour consulter ses messages.";
    if (inGroup) {
      const team = await rows(db.from("coach_teams").select("id,coach_id,name").eq("id", scope.teamId).eq("coach_id", coachId).maybeSingle(), input.signal);
      if (team.data?.id !== scope.teamId || team.data.coach_id !== coachId) return forbidden;
      if (!isCoach) {
        const membership = await rows(db.from("coach_team_members").select("athlete_id,team_id")
          .eq("team_id", scope.teamId).eq("athlete_id", scope.userId).maybeSingle(), input.signal);
        if (membership.data?.team_id !== scope.teamId || membership.data.athlete_id !== scope.userId) return forbidden;
      }
      const result = await rows(filterDates(db.from("coach_team_messages").select("team_id,coach_id,content,created_at")
        .eq("team_id", scope.teamId).eq("coach_id", coachId), "created_at", input.window).order("created_at", { ascending: false }).limit(3), input.signal);
      return entries("Messages du groupe " + clean(team.data.name), (result.data || []).filter(row => row.team_id === scope.teamId && row.coach_id === coachId)
        .map(row => join(date(row.created_at), clean(row.content, 400))));
    }
    if (!athleteId) return "Ouvre une conversation dans Messagerie pour choisir les messages à consulter.";
    const link = await rows(db.from("coach_athletes").select("coach_id,athlete_id")
      .eq("coach_id", coachId).eq("athlete_id", athleteId).maybeSingle(), input.signal);
    if (link.data?.athlete_id !== athleteId || link.data.coach_id !== coachId) return forbidden;
    const result = await rows(filterDates(db.from("coach_messages").select("coach_id,athlete_id,sender_id,content,created_at")
      .eq("coach_id", coachId).eq("athlete_id", athleteId), "created_at", input.window).order("created_at", { ascending: false }).limit(3), input.signal);
    return entries("Messages de la conversation directe", (result.data || []).filter(row => row.coach_id === coachId && row.athlete_id === athleteId)
      .map(row => join(date(row.created_at), row.sender_id === scope.userId ? "Toi" : isCoach ? "Athlète" : "Coach", clean(row.content, 400))));
  }

  async function questionnaires(db, scope, input) {
    const coachId = scope.role === "coach" ? scope.userId : scope.coachId;
    if (!coachId) return "Aucun coach lié pour cette rubrique.";
    let query = db.from("coach_questionnaires").select("id,coach_id,athlete_id,title,description,due_at,active,questions")
      .eq("coach_id", coachId);
    if (scope.role === "athlete") query = query.eq("active", true).or("athlete_id.eq." + scope.userId + ",athlete_id.is.null");
    const forms = await rows(query.order("created_at", { ascending: false }).limit(limit), input.signal);
    const allowed = (forms.data || []).filter(row => row.coach_id === coachId &&
      (scope.role === "coach" || row.active && (row.athlete_id == null || row.athlete_id === scope.userId)));
    const ids = allowed.map(row => row.id);
    let replies = [];
    if (ids.length && scope.role === "athlete") {
      const result = await rows(db.from("questionnaire_responses").select("questionnaire_id,athlete_id,submitted_at,answers")
        .eq("athlete_id", scope.userId).in("questionnaire_id", ids), input.signal);
      replies = (result.data || []).filter(row => row.athlete_id === scope.userId && ids.includes(row.questionnaire_id));
    }
    const wantsAnswers = /\b(?:mes reponses|qu ai je repondu|j ai repondu)\b/.test(normalize(input.question));
    return entries("Questionnaires", allowed.map(form => {
      const answer = replies.find(row => row.questionnaire_id === form.id);
      const note = wantsAnswers && answer && Array.isArray(form.questions) ? form.questions.slice(0, 5).map(question => {
        const value = answer.answers?.[question.id];
        return typeof value === "string" && value.trim() ? clean(question.label, 60) + " — " + clean(value, 100) : "";
      }).filter(Boolean).join(" · ") : "";
      return join(clean(form.title), describe("Échéance", date(form.due_at)), answer ? "Répondu" : form.active ? "Ouvert" : "Fermé", note || clean(form.description, 140));
    }));
  }

  async function metrics(db, topic, scope, input) {
    const days = Number(normalize(input.question).match(/\b(7|30|90|180) (?:derniers )?jours\b/)?.[1]) || 30;
    const body = topic === "health" ? { action: "health_summary", days, timeZone: scope.timeZone || "UTC" }
      : topic === "quantum" ? { action: "overview", athleteId: scope.athleteId, asOf: scope.today }
      : { action: "performance", athleteId: scope.athleteId, asOf: scope.today, days };
    const result = await db.functions.invoke(topic === "quantum" ? "athlys-quantum-analysis" : "athlys-performance-analysis",
      { body, signal: input.signal });
    if (result.error || result.data?.error) return unavailable;
    const summary = result.data || {};
    const s = summary.summary || {};
    if (topic === "health") return entries("Mesures synchronisées · " + days + " jours", [
      describe("Pas moyens par jour", quantity(summary.averageSteps, "pas")),
      describe("Distance quotidienne moyenne", quantity(summary.averageDistanceKm, "km")),
      describe("Calories actives moyennes", quantity(summary.averageActiveCalories, "kcal")),
      describe("Fréquence cardiaque moyenne mesurée", quantity(summary.averageHeartRate, "bpm")),
      describe("Dernier poids mesuré", join(quantity(summary.latestWeight?.value, "kg"), date(summary.latestWeight?.at)))
    ].filter(Boolean));
    if (topic === "quantum") return entries("Athlys Quantum", [
      describe("Charge saisie sur 7 jours", quantity(s.weekLoadAU, "UA")), describe("Séances renseignées sur 28 jours", number(s.complete28)),
      describe("Comparaisons conservées", number(s.predictionCount))
    ].filter(Boolean));
    return entries("Analyse de l’entraînement · " + days + " jours", [
      describe("Séances enregistrées", number(s.observedSessions)),
      describe("Durée cumulée", quantity(s.totalMinutes, "min")), s.completeSessions ? describe("Charge sRPE", quantity(s.totalLoad, "UA")) : "",
      s.completeSessions ? describe("Charge aiguë", quantity(s.acuteLoad, "UA")) : "",
      s.completeSessions ? describe("ATL", number(s.ewma?.atl)) : "", s.completeSessions ? describe("CTL", number(s.ewma?.ctl)) : "",
      s.completeSessions ? describe("TSB", number(s.ewma?.tsb)) : "", describe("Ratio de charge", quantity(s.acuteChronicRatioPercent, "%"))
    ].filter(Boolean));
  }

  async function roster(db, scope, input) {
    if (scope.role !== "coach") return "La liste des athlètes rattachés est disponible dans l’espace Coach. Tu peux me demander qui est ton coach.";
    const countOnly = context.countQuestion(input.question);
    const links = () => db.from("coach_athletes").select(countOnly ? "athlete_id" : "coach_id,athlete_id", { count: "exact", head: countOnly })
      .eq("coach_id", scope.userId);
    const query = scope.targetId ? links().eq("athlete_id", scope.targetId) : links();
    if (countOnly) {
      const result = await rows(query, input.signal);
      return Number.isInteger(result.count) ? number(result.count) + " athlète(s) rattaché(s) à ton compte Coach." : unavailable;
    }
    const maxNames = 40;
    const result = await rows(query.order("athlete_id").limit(maxNames), input.signal);
    const ids = [...new Set((result.data || []).filter(row => row.coach_id === scope.userId && row.athlete_id &&
      (!scope.targetId || row.athlete_id === scope.targetId)).map(row => row.athlete_id))];
    if (!ids.length) return scope.targetId ? "Cet athlète n’est plus rattaché à ton compte." : "Aucun athlète n’est rattaché à ton compte Coach.";
    const people = await rows(db.from("profiles").select("id,full_name,first_name,last_name").in("id", ids), input.signal);
    const fresh = await rows(links().in("athlete_id", ids), input.signal);
    const allowed = new Set((fresh.data || []).filter(row => row.coach_id === scope.userId && ids.includes(row.athlete_id)).map(row => row.athlete_id));
    if (allowed.size !== ids.length) return "L’effectif a changé pendant la consultation. Relance ta question pour afficher la liste à jour.";
    const names = (people.data || []).filter(row => allowed.has(row.id))
      .map(row => clean(row.full_name || [row.first_name, row.last_name].filter(Boolean).join(" "))).filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "fr"));
    const total = Number.isInteger(result.count) ? result.count : ids.length;
    const label = number(total) + " athlète" + (total === 1 ? " rattaché" : "s rattachés");
    if (!names.length) return label + ". Les noms ne sont pas disponibles actuellement.";
    return entries(label, names, total > names.length ? names.length + " noms affichés. Ouvre Équipe pour consulter l’effectif." : "");
  }

  async function readTopic(db, topic, scope, input) {
    if (topic === "roster") return roster(db, scope, input);
    if (topic === "scopedLoad") return scopedLoad(db, scope, input);
    if (topic.startsWith("history:")) return history(db, scope, { ...input, historyTopic:topic.slice("history:".length) });
    if (athleteLists[topic]) return athleteList(db, topic, scope, input);
    if (topic === "profile") return profile(db, scope, input);
    if (topic === "history") return history(db, scope, input);
    if (topic === "programDetail") return programDetail(db, scope, input);
    if (topic === "messages") return messages(db, scope, input);
    if (topic === "questionnaires") return questionnaires(db, scope, input);
    if (topic === "cycle") {
      const data = Array.isArray(scope.cycle) && scope.cycle.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row?.start)
        && (!input.window || row.start >= input.window[0] && row.start <= input.window[1]));
      return entries("Journal de cycle enregistré sur cet appareil", (data || []).slice().sort((a, b) => b.start.localeCompare(a.start)).slice(0, limit)
        .map(row => join(date(row.start), describe("Symptômes notés", ({ none: "aucun", mild: "légers", moderate: "modérés", severe: "importants" })[row.symptoms]), clean(row.notes, 200))));
    }
    if (topic === "notifications") {
      let query = db.from("athlys_notifications").select("user_id,title,body,created_at,read_at", { count: "exact" }).eq("user_id", scope.userId);
      if (/\bnon lues?\b/.test(normalize(input.question))) query = query.is("read_at", null);
      const result = await rows(filterDates(query, "created_at", input.window).order("created_at", { ascending: false }).limit(limit), input.signal);
      const visible = (result.data || []).filter(row => row.user_id === scope.userId);
      return entries("Notifications", visible.map(row => join(date(row.created_at), clean(row.title), clean(row.body, 160))),
        result.count > visible.length ? result.count + " notifications dans ce périmètre." : "");
    }
    if (topic === "exercises") {
      let query = db.from("exercise_library").select("title,category,discipline,duration_minutes,instructions", { count: "exact" });
      const category = normalize(input.question).match(/\b(?:de|d) (force|vitesse|mobilite|endurance|technique|recuperation)\b/)?.[1];
      if (category) query = query.eq("category", category);
      const result = await rows(query.order("title").limit(limit), input.signal);
      return entries("Bibliothèque d’exercices", (result.data || []).map(row => join(clean(row.title), clean(row.category), clean(row.discipline),
        quantity(row.duration_minutes, "min"), clean(row.instructions, 160))), result.count > limit ? result.count + " exercices visibles dans la bibliothèque." : "");
    }
    if (topic === "team") {
      const coachId = scope.role === "coach" ? scope.userId : scope.coachId;
      if (!coachId) return "Aucun groupe de coach rattaché à ce compte.";
      const result = await rows(db.from("coach_teams").select("id,coach_id,name,discipline,category", { count: "exact" })
        .eq("coach_id", coachId).order("name").limit(limit), input.signal);
      const teamRows = (result.data || []).filter(row => row.coach_id === coachId);
      if (context.countQuestion(input.question) && Number.isInteger(result.count)) return number(result.count) + " groupe(s) visible(s).";
      return entries("Groupes accessibles", teamRows.map(row => join(clean(row.name), clean(row.discipline), clean(row.category))),
        result.count > teamRows.length ? result.count + " groupes visibles. Ouvre Équipe pour consulter la liste." : "");
    }
    if (topic === "workspace") {
      const own = await profile(db, scope, input);
      if (own === forbidden) return own;
      return own + "\n\nTu peux consulter ici le journal et la charge, l’agenda, les programmes, les performances, les objectifs, les groupes, les messages, les questionnaires, les notes, les notifications, le matériel et la bibliothèque."
        + (scope.role === "athlete" ? " Tes mesures, tes ressentis, tes données synchronisées et ton cycle sont accessibles depuis ton espace personnel." : " Tu peux aussi chercher une comparaison dans Athlys Quantum avec l’athlète sélectionné.");
    }
    if (["performance", "quantum", "health"].includes(topic)) return metrics(db, topic, scope, input);
    return "";
  }

  async function answer(db, topics, scope, question, signal, historyTopic, inheritedWindow, sessionLoad) {
    if (!scope.userId || !["athlete", "coach"].includes(scope.role)) return forbidden;
    if (scope.role === "athlete" && scope.athleteId !== scope.userId) return forbidden;
    const input = { question, signal, window: range(question, scope.today) || inheritedWindow, historyTopic, sessionLoad };
    const chosen = Array.from(new Set(topics)).slice(0, 4);
    const coachRole = async () => {
      if (!db || signal?.aborted) return false;
      try {
        const role = await rows(db.from("profiles").select("id,role").eq("id", scope.userId).maybeSingle(), signal);
        return role.data?.id === scope.userId && role.data.role === "coach";
      } catch (_) { return false; }
    };
    if (scope.role === "coach" && !await coachRole()) return forbidden;
    const requiresSharing = topic => athleteTopics.has(topic) || topic.startsWith("history:");
    const needsShare = scope.role === "coach" && chosen.some(requiresSharing);
    const shared = needsShare ? await context.coachCanRead(db, scope.userId, scope.athleteId) : false;
    const replies = await Promise.all(chosen.map(async topic => {
      if (scope.role === "coach" && ownTopics.has(topic)) return forbidden;
      if (scope.role === "coach" && requiresSharing(topic) && !scope.athleteId) return "Sélectionne un athlète dans Analyse ou indique son prénom et son nom.";
      if (scope.role === "coach" && requiresSharing(topic) && !shared) return forbidden;
      if (topic === "quantum" && scope.role !== "coach") return "Athlys Quantum est disponible dans l’espace Coach. L’analyse athlète est accessible ici.";
      if (topic === "cycle") return readTopic(db, topic, scope, input);
      if (!db) return unavailable;
      try {
        const reply = await readTopic(db, topic, scope, input);
        return reply;
      } catch (_) {
        return unavailable;
      }
    }));
    if (signal?.aborted) return "";
    if (scope.role === "coach" && !await coachRole()) return forbidden;
    if (shared && !await context.coachCanRead(db, scope.userId, scope.athleteId)) return forbidden;
    return Array.from(new Set(replies.filter(Boolean))).join("\n\n");
  }

  function clubTopics(question, people) {
    const q = normalize(question);
    if (/\b(?:supprime|efface|ajoute|cree|modifie|transfere|envoie|publie|exporte|partage)\b/.test(q)) return [];
    const named = namedSubject(question, people);
    const result = [];
    if (/\b(?:identite du club|nom du club|numero ffa|notre club|parametres du club|ma structure|toutes? (?:mes|les) (?:infos|donnees|informations))\b/.test(q)) result.push("club_profile");
    if (/\b(?:synchronisation|journal ffa|statut du connecteur|evenements ffa)\b/.test(q)) result.push("club_federation");
    if (/\b(?:administrateurs?|gestionnaires?|equipe et acces|roles du club|membres de l equipe)\b/.test(q)) result.push("club_access");
    if ((named || context.workspaceTopics(question,true).includes("roster") || /\b(?:ma fiche|registre|liste des membres|coordonnees|(?:mes|nos) (?:athletes|adherents|membres)|(?:qui|combien|quels?)\b.{0,40}\b(?:membres|adherents|athletes|effectif|inscrits)|qui (?:fait partie|est membre|est inscrit|sont inscrits) (?:du|dans le|au|chez nous)|(?:personnes|sportifs) (?:inscrits?|rattache\w*|affilie\w*) au club)\b/.test(q)) &&
      (!/\blicences?\b/.test(q) || /\b(?:et|ainsi que)\b/.test(q))) result.push("club_people");
    if (/\b(?:licences?|cotisations?|paiements?|pps)\b/.test(q)) result.push("club_licenses");
    return result;
  }

  async function clubMembership(db, scope, signal) {
    const result = await rows(db.from("club_memberships").select("club_id,user_id,role").eq("club_id", scope.clubId).eq("user_id", scope.userId).maybeSingle(), signal);
    const membership = result.data;
    return membership?.club_id === scope.clubId && membership.user_id === scope.userId &&
      ["owner", "admin", "registrar", "coach", "viewer"].includes(membership.role) ? membership.role : null;
  }

  async function clubTopicAnswer(db, topic, scope, role, question, signal, previousQuestion) {
    const subject = previousQuestion || question;
    const named = namedSubject(subject, scope.people);
    const mine = /\b(?:ma fiche|ma licence|mes coordonnees)\b/.test(normalize(subject));
    if (named?.ambiguous) return "Plusieurs personnes correspondent. Précise le prénom et le nom.";
    if (topic === "club_profile") {
      const result = await rows(db.from("clubs").select("id,name,season,ffa_club_number,region,department").eq("id", scope.clubId).maybeSingle(), signal);
      const club = result.data;
      return club?.id === scope.clubId ? entries("Fiche du club actif", [
        join(clean(club.name), describe("Saison", clean(club.season)), describe("Numéro FFA", clean(club.ffa_club_number))),
        join(clean(club.region), clean(club.department))
      ].filter(Boolean)) : forbidden;
    }
    if (topic === "club_federation") {
      const result = await rows(db.from("club_ffa_sync_events").select("club_id,created_at,action,status,message")
        .eq("club_id", scope.clubId).order("created_at", { ascending: false }).limit(limit), signal);
      return entries("Journal des opérations FFA", (result.data || []).filter(row => row.club_id === scope.clubId)
        .map(row => join(date(row.created_at), clean(row.action), clean(row.status), clean(row.message, 200))));
    }
    if (topic === "club_access") {
      const result = await rows(db.from("club_memberships").select("club_id,role", { count: "exact" }).eq("club_id", scope.clubId).limit(100), signal);
      const roles = { owner: "Propriétaires", admin: "Administrateurs", registrar: "Gestionnaires licences", coach: "Coachs", viewer: "Lecture seule" };
      const allowed = (result.data || []).filter(row => row.club_id === scope.clubId);
      return entries("Accès au club", Object.keys(roles).filter(key => allowed.some(row => row.role === key))
        .map(key => roles[key] + " · " + allowed.filter(row => row.role === key).length),
        result.count > allowed.length ? result.count + " accès. Ouvre Équipe & accès pour examiner le reste." : "");
    }
    if (topic === "club_people") {
      if (!named?.id && !mine && /\b(?:email|telephone|coordonnees|fiche) de\b/.test(normalize(question))) {
        return "Indique le prénom et le nom d’une personne du registre.";
      }
      const membersCount = !named?.id && !mine && context.countQuestion(question);
      const showContacts = (named?.id || mine) && /\b(?:coordonnees|courriel|email|e mail|mail|telephone|fiche|notes)\b/.test(normalize(question));
      const fields = "id,club_id,profile_id,first_name,last_name,person_type,active" +
        (showContacts ? ",email,phone,notes" : "");
      let query = db.from("club_people").select(membersCount ? "id" : fields, { count: "exact", head: membersCount }).eq("club_id", scope.clubId);
      const onlyAthletes = !named?.id && !mine && /\b(?:at[h]?letes?|athltes?|athlets?|sportifs?)\b/.test(normalize(subject));
      if (onlyAthletes) query = query.eq("person_type", "athlete");
      if (mine && !named?.id) query = query.eq("profile_id", scope.userId);
      if (named?.id) query = query.eq("id", named.id);
      if (membersCount) {
        const result = await rows(query, signal);
        return Number.isInteger(result.count) ? number(result.count) + (onlyAthletes ? " athlète(s)" : " personne(s)") + " dans le registre du club actif." : unavailable;
      }
      const result = await rows(query.order("last_name").limit(25), signal);
      const visible = (result.data || []).filter(row => row.club_id === scope.clubId &&
        (!named?.id || row.id === named.id) && (!mine || named?.id || row.profile_id === scope.userId) && (!onlyAthletes || row.person_type === "athlete"));
      return entries("Registre du club", visible.map(row => join(clean(row.first_name + " " + row.last_name),
        clean(row.person_type), row.active === false ? "Inactif" : "",
        showContacts ? join(clean(row.email), clean(row.phone), clean(row.notes, 160)) : "")),
        result.count > visible.length ? result.count + " fiches visibles. Précise un nom pour retrouver une fiche." : "");
    }
    if (topic === "club_licenses") {
      if (!["owner", "admin", "registrar"].includes(role)) return "Ton rôle dans le club ne permet pas de consulter les dossiers de licences.";
      let personId = named?.id;
      if (!personId && !mine && /\blicence (?:de|du) (?!club\b|la saison\b)/.test(normalize(question))) {
        return "Indique le prénom et le nom de la personne dont tu veux consulter la licence.";
      }
      if (mine && !personId) {
        const result = await rows(db.from("club_people").select("id,club_id,profile_id").eq("club_id", scope.clubId).eq("profile_id", scope.userId).limit(2), signal);
        const matching = (result.data || []).filter(row => row.club_id === scope.clubId && row.profile_id === scope.userId);
        if (matching.length !== 1) return "Je n’ai pas trouvé de fiche de licence unique reliée à ton compte dans ce club.";
        personId = matching[0].id;
      }
      if (!personId && /\b(?:combien|nombre|restent|eta[tt]|actives?|dossiers)\b/.test(normalize(question)) &&
        !/\b(?:cotisations?|paiements?|pps)\b/.test(normalize(question))) {
        return await context.clubReply(db, scope.userId, scope.clubId, scope.season, "licenses") ?? forbidden;
      }
      let query = db.from("club_licenses").select("club_id,person_id,season,license_number,license_type,workflow_status,federation_status,pps_status,valid_until,payment_status,fee_amount_cents")
        .eq("club_id", scope.clubId);
      if (scope.season) query = query.eq("season", scope.season);
      if (personId) query = query.eq("person_id", personId);
      const q = normalize(subject);
      if (!personId && /\b(?:non paye\w*|impaye\w*|en attente de paiement)\b/.test(q)) query = query.in("payment_status", ["unpaid", "partially_paid"]);
      const result = await rows(query.order("updated_at", { ascending: false }).limit(limit), signal);
      const labels = scope.labels || {};
      const lookup = Object.fromEntries((scope.people || []).map(row => [row.id, clean(row.first_name + " " + row.last_name)]));
      return entries("Dossiers de licences", (result.data || []).filter(row => row.club_id === scope.clubId &&
        (!scope.season || row.season === scope.season) && (!personId || row.person_id === personId)).map(row => join(
          lookup[row.person_id], clean(row.license_type), personId ? describe("N°", clean(row.license_number)) : "",
          describe("Dossier", clean(labels.workflow?.[row.workflow_status] || row.workflow_status)),
          describe("FFA", clean(labels.workflow?.[row.federation_status] || row.federation_status)),
          describe("PPS", clean(labels.pps?.[row.pps_status] || row.pps_status)),
          describe("Fin", date(row.valid_until)), describe("Cotisation", quantity(Number.isFinite(row.fee_amount_cents) ? row.fee_amount_cents / 100 : null, "€")),
          describe("Paiement", clean(labels.payment?.[row.payment_status] || row.payment_status)))));
    }
    return "";
  }

  async function clubAnswer(db, topics, scope, question, signal, previousQuestion) {
    if (!db || !scope.userId || !scope.clubId) return null;
    try {
      const role = await clubMembership(db, scope, signal);
      if (!role || scope.role && scope.role !== role) return null;
      const replies = await Promise.all(Array.from(new Set(topics)).slice(0, 4)
        .map(topic => clubTopicAnswer(db, topic, scope, role, question, signal, previousQuestion).catch(() => unavailable)));
      if (await clubMembership(db, scope, signal) !== role || signal?.aborted) return null;
      return replies.filter(Boolean).join("\n\n");
    } catch (_) {
      return null;
    }
  }

  return Object.freeze({ answer, wantsHistory, range, namedSubject, unmatchedSubject, historyTopics, clubTopics, clubAnswer,
    historicalTopics: Object.keys(histories), accessDenied: forbidden });
});
