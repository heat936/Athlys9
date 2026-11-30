(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AthlysAssistantContext = api;
})(globalThis, function () {
  "use strict";

  const knowledgeColumns = "id,topic,title,content,keywords,source_label,source_url,active";
  const knowledgeLimit = 100;
  const stopWords = new Set("avec dans des est les pour par que quel quelle quels quelles quoi comment pourquoi entre peut peux sont une sur plus mon mes notre nos club athlys faire c est".split(" "));
  const normalize = value => String(value ?? "").toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const accountWords = value => normalize(value)
    .replace(/\b(?:atletes?|atlhetes?|athltes?|athlets?|athlettes?)\b/g, "athletes")
    .replace(/\b(?:entrainne|entrainee)\b/g, "entraine")
    .replace(/\bnotif(?:s)?\b/g, "notifications")
    .replace(/\b(?:equippe|effectiff?)\b/g, word => word.startsWith("equi") ? "equipe" : "effectif");
  const countQuestion = value => /\b(?:combien|quel (?:est le )?(?:nombre|total)|nombre (?:de|d)|total (?:de|des)|ca (?:fait|donne) combien|effectif total|on est a combien)\b/.test(accountWords(value));
  const rosterPatterns = [
    /\b(?:(?:mes|nos) athletes|mes sportif\w*|membres de mon equipe|(?:mon|notre) (?:effectif|equipe)|effectif de (?:l equipe|mon equipe))\b/,
    /\b(?:liste|noms|nombre|effectif) (?:de|des|d) athletes\b|\b(?:athletes?|sportif\w*) (?:sont )?(?:rattaches?|affilies?|lies?|suivis?|assignes?)\b/,
    /\b(?:athletes?|personnes|gens|sportif\w*) que (?:j |je )(?:entraine|suis|coache|accompagne|ai (?:ajoute|rattache|lie|inscrit)\w*)\b/,
    /\b(?:qui|combien|lesquels?)\b.{0,38}\b(?:je|j) (?:entraine|coache|accompagne|encadre)\b/,
    /\b(?:je|j) (?:entraine|coache|suis|accompagne|encadre) (?:qui|combien|quels? athletes)\b/,
    /\b(?:qui|liste|composition)\b.{0,36}\b(?:dans |de )?(?:mon|notre) equipe\b/,
    /\bqui (?:est|sont|fait partie) (?:rattache(?:s)? a moi|dans (?:mon|notre) equipe|sous ma responsabilite|a ma charge)\b/,
    /^(?:(?:c est quoi|donne moi|montre moi|quel est|l) (?:l )?)?effectif(?: total)?$/
  ];
  const groupQuestion = /\b(?:mes groupes|mon groupe|les groupes|groupes? (?:d entrainement|de mon coach)|effectif (?:du|de mon) groupe|comparatif equipe)\b/;
  const terms = value => new Set(normalize(value).split(" ").filter(word => word.length >= 3 && !stopWords.has(word))
    .map(word => word.length > 4 ? word.replace(/s$/, "") : word));
  const numeric = value => value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
  const text = (value, size = 120) => String(value ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, size);
  const date = value => {
    const parsed = new Date(value);
    return value && Number.isFinite(parsed.getTime()) ? parsed.toLocaleDateString("fr-FR", {dateStyle:"medium"}) : "";
  };
  const numberFr = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });

  function sourceUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
    } catch (_) {
      return "";
    }
  }

  function rankKnowledge(rows, prompt) {
    const query = terms(prompt);
    const ranked = (Array.isArray(rows) ? rows : []).filter(row => row?.active === true).map(row => {
      const keywordTokens = terms(Array.isArray(row.keywords) ? row.keywords.join(" ") : "");
      const mainTokens = terms([row.title, row.topic].join(" "));
      const contentTokens = terms(String(row.content ?? "").slice(0, 1800));
      let score = 0;
      for (const term of query) {
        if (keywordTokens.has(term)) score += 5;
        if (mainTokens.has(term)) score += 4;
        if (contentTokens.has(term)) score += 1;
      }
      return {
        score,
        title: text(row.title, 140),
        content: text(row.content, 440),
        label: text(row.source_label || "Base de connaissances Athlys"),
        url: sourceUrl(row.source_url)
      };
    }).filter(row => row.score >= 4 && row.title && row.content)
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "fr"));
    const [first, second] = ranked;
    if (!first) return [];
    const shortlist = second && first.score - second.score < 6 ? [first, second] : [first];
    return shortlist.map(({ score, ...source }) => source);
  }

  async function readKnowledge(db, question) {
    if (!db) return [];
    try {
      const { data, error } = await db.from("assistant_knowledge").select(knowledgeColumns)
        .eq("active", true).order("created_at", { ascending: false }).limit(knowledgeLimit);
      return error ? [] : rankKnowledge(data, question);
    } catch (_) {
      return [];
    }
  }

  function knowledgeReply(sources) {
    return sources.map(source => source.title + " · " + source.content).join("\n\n");
  }

  function missingSessionDuration(q) {
    return /\brpe\b/.test(q)
      && /\b(?:sans (?:la |une )?duree|aucune duree|duree (?:absente|manquante|non renseignee|n a pas ete renseignee))\b/.test(q);
  }

  function appTopic(question) {
    const q = accountWords(question);
    const action = /\b(?:enregistre|note|noter|garder une trace|garde une trace|consigne|ajoute|cree|creer|prepare|preparer|programme moi|planifie|reserve|modifie|supprime|annule|ouvre|lance)\b/.test(q);
    if (action || /^(?:mon |un |nouveau )?programme\s*(?:d entrainement)?$/.test(q)) return null;
    const personal = /\b(?:mes?|mon|ma|moi|j ai|je|notre|nos|ses|son|sa|leurs?|athlete selectionne|dans (?:athlys|l application|le journal)|de l athlete)\b/.test(q);
    const dateScope = /\b(?:dernier(?:e|es|s)?|prochain(?:e|es|s)?|recent(?:e|es|s)?|hier|aujourd hui|demain|cette semaine|semaine derniere|depuis lundi)\b/.test(q);
    if (/\b(?:dual perception|double perception)\b/.test(q)
      || /\b(?:ecart|compare|comparaison|difference)\b/.test(q) && /\b(?:rpe|ressenti)\b/.test(q)
        && /\b(?:coach|entraineur|observation)\b/.test(q)) return "dual";
    if (!dateScope && missingSessionDuration(q) && !hasWorkspaceReference(question)) return null;
    if (!personal && !dateScope) return null;
    if (/\b(?:sommeil|douleur|sante|menstru\w*|capteur|montre|diagnosti\w*|traitement)\b/.test(q)) return "private";
    if (/\b(?:record(?:s)?|meilleur(?:e|es|s)? (?:marque|chrono|lancer|saut)s?|pb)\b/.test(q)) return "records";
    if (/\bobjectif\w*\b/.test(q)) return "goals";
    if (/\b(?:progression|progresse|stagne|evolution)\w*\b/.test(q)) return /\bcharge\b/.test(q) ? "load" : "progress";
    if (/\b(?:competition|resultat|performance)\w*\b/.test(q)) return "results";
    if (/\b(?:agenda|calendrier|creneau|evenement)\w*\b/.test(q) || /\bprochain\w* (?:seance|entrainement)\b/.test(q)
      || /\b(?:j ai quoi|qu est ce qui est prevu|quoi de prevu|qu est ce que j ai)\b/.test(q) && /\b(?:demain|aujourd hui|cette semaine|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/.test(q)) return "events";
    if (/\b(?:programme|microcycle|plan d entrainement)\w*\b/.test(q)) return "programs";
    if (/\b(?:bilan|fais le point|vue d ensemble|resume)\b/.test(q) && !/\b(?:objectif|record|competition)\w*\b/.test(q)) return "overview";
    if (/\b(?:seance|entrainement|journal|footing|sortie)\w*\b/.test(q) && !/\b(?:charge|calcule|estime|ressenti)\b/.test(q)) return "logs";
    if (/\b(?:ressenti|forme|fatigue)\b/.test(q) && !/\bcharge\b/.test(q)) return "checkins";
    if (/\b(?:charge|rpe|volume)\b/.test(q)) return "load";
    return null;
  }

  function requestsKnowledge(value) {
    return /\b(?:selon athlys|base de connaissances|corpus athlys|source(?:s)? athlys)\b/.test(normalize(value));
  }

  function techniqueObservations(q) {
    const count = q.match(/\b(deux|trois|quatre|[2-4]) (?:[a-z]+ )?(?:observations?|reperes?|points?)\b/);
    if (!count) return "";
    const length = { deux: 2, trois: 3, quatre: 4 }[count[1]] ?? Number(count[1]);
    let observations;
    if (/\blancers? (?:de|du) poids\b/.test(q)) {
      observations = [
        "Vérifie que les appuis restent stables pendant le transfert.",
        "Observe si le poids reste près du cou jusqu’à la poussée.",
        "Observe l’enchaînement de l’action des jambes et de la poussée du bras.",
        "Regarde si le lanceur retrouve son équilibre après le lâcher."
      ];
    } else if (/\bperche\b/.test(q) && /\b(?:educatifs? sans saut|sans saut|course d elan)\b/.test(q)) {
      observations = [
        "Vérifie que les foulées de la course d’élan restent régulières.",
        "Repère si la prise reste stable et la perche portée sans à-coups.",
        "Observe quand la perche est présentée par rapport aux derniers appuis.",
        "Note si le regard reste orienté vers le repère d’élan."
      ];
    }
    if (!observations) return "";
    const dash = /\btirets?\b/.test(q);
    return observations.slice(0, length).map((line, index) => (dash ? "- " : index + 1 + ". ") + line).join("\n");
  }

  function trainingMethodReply(value, area = "sport") {
    if (requestsKnowledge(value) || appTopic(value) || hasWorkspaceReference(value)) return "";
    const q = normalize(String(value).replace(/×/g, " x "));
    const running = /\b(?:course|coureu\w*|running|footing|pas|foulee|kilometre)\b/.test(q);
    const pace = /\ballure\b/.test(q);
    const cadence = /\bcadence\b/.test(q);
    const rpe = /\brpe\b/.test(q);
    if (/^(?:bonjour|bonsoir|salut|hello|coucou)$/.test(q)) return area === "club"
      ? "Bonjour ! Tu peux me demander combien de licences sont actives cette saison."
      : "Bonjour ! Tu peux me demander ton bilan de la semaine ou me décrire une séance à consigner.";
    if (/^(?:que peux tu faire|a quoi sers tu|quelles sont tes fonctions)$/.test(q)) return area === "club"
      ? "Je peux retrouver les effectifs, les dossiers de licence et ton rôle dans le club actif."
      : "Je peux retrouver tes séances, comparer la charge de deux périodes ou préparer une saisie que tu valides ensuite.";
    if (/^(?:merci|merci beaucoup|c est clair|parfait)$/.test(q)) return "Avec plaisir.";
    if (/\b(?:ou|comment)\b.*\b(?:voir|ouvrir|trouver|consulter)\b.*\banalyses?\b/.test(q)) return "Sur ordinateur, ouvre Analyse dans le menu latéral. Sur mobile, ouvre Plus puis Analyse.";
    const observations = techniqueObservations(q);
    if (observations) return observations;
    if (rpe && /\b(?:srpe|s rpe|session rpe)\b/.test(q) && /\b(?:different\w*|difference|calcul\w*|signifi\w*|quoi|explique)\b/.test(q)) {
      return "Le RPE est l’effort ressenti sur 10. La charge sRPE multiplie ce score par la durée de la séance en minutes. Par exemple, 45 min à RPE 6,5 donnent 292,5 UA.";
    }
    if (rpe && /\b(?:que signifie|qu est ce|c est quoi|defini\w*|signifi\w*)\b/.test(q)) {
      return "RPE signifie « perception de l’effort ». Dans Athlys, indique sur 10 la difficulté que tu as ressentie pendant la séance. Par exemple, RPE 3 correspond à un effort plutôt facile.";
    }
    if (/\blancers? (?:de|du) poids\b/.test(q) && /\b(?:masse|poids) (?:de l engin|du projectile)\b/.test(q)
      && /\b(?:pourquoi|comparer?|comparaison|noter|consigner|mesurer)\b/.test(q)) {
      return "Note la masse de l’engin avec la distance. Compare les distances entre essais réalisés avec la même masse et la même technique. Si la masse change, classe les essais séparément avant d’évaluer la progression.";
    }
    if (pace && /\b(?:calcul\w*|combien|quelle)\b/.test(q) && !cadence && !rpe) {
      const distance = String(value).match(/(\d+(?:[.,]\d+)?)\s*(km|m)\b/i);
      const duration = String(value).match(/(\d+(?:[.,]\d+)?)\s*(?:minutes?|min)\b/i);
      if (distance && duration) {
        const km = Number(distance[1].replace(",", ".")) / (distance[2].toLowerCase() === "m" ? 1000 : 1);
        const minutes = Number(duration[1].replace(",", "."));
        if (km > 0 && minutes > 0 && Number.isFinite(minutes/km)) {
          const seconds = Math.round(60*minutes/km);
          return number(minutes) + " min ÷ " + number(km) + " km = " + Math.floor(seconds/60) + " min "
            + String(seconds%60).padStart(2,"0") + " s/km.";
        }
      }
    }
    if (pace && cadence && (running || !/\b(?:cyclisme|velo|natation|rameur|aviron)\b/.test(q))) {
      return "En course, la cadence compte les pas par minute, par exemple 170 pas/min. L’allure indique le temps pour parcourir un kilomètre, par exemple 5 min 30 s/km.";
    }
    if (pace && rpe && /\b(?:differ\w*|distingu\w*|prescri\w*|compare\w*)\b/.test(q)) {
      return "Une consigne d’allure fixe une vitesse ou un temps par kilomètre, par exemple 5 min 30 s/km. Une consigne de RPE fixe l’effort ressenti à viser, par exemple 6/10, et la vitesse peut s’ajuster selon le terrain ou la fatigue.";
    }
    if (/\bechauff\w*\b/.test(q) && /\bsprints?\b/.test(q) && /\b(?:deux|2)\b/.test(q)) {
      return "1. Marche active puis trot facile, en augmentant progressivement le rythme.\n2. Accélérations progressives sur une ligne droite, avec retour en marchant entre les passages.";
    }
    if (/\batl\b/.test(q) && /\bctl\b/.test(q) && /\b(?:difference|distingue|explique|signifi\w*)\b/.test(q)) {
      return "L’ATL résume la charge récente. Le CTL résume la charge sur une période plus longue. Compare surtout leur évolution pour le même athlète, avec les mêmes paramètres de calcul.";
    }
    if (missingSessionDuration(q) || (rpe && /\b(?:seul|sans|aucun\w*)\b/.test(q) && /\b(?:duree|temps)\b/.test(q))) {
      return "Il faut connaître la durée de la séance pour calculer sa charge sRPE. Sans elle, le RPE indique seulement l’effort perçu sur 10. La charge en UA se calcule en multipliant les minutes par le RPE.";
    }
    if (/\bmarche athletique\b/.test(q) && /\bcourse\b/.test(q) && /\b(?:difference|distingu\w*|compare\w*)\b/.test(q)) {
      return "En marche athlétique, la perte de contact avec le sol ne doit pas être visible et la jambe d’appui doit rester tendue du premier contact jusqu’au passage à la verticale. En course, une phase de suspension est possible et le genou peut se fléchir pendant l’appui.";
    }
    if (/\b(?:explique\w*|ce qu est|que veut dire|que signifie|interpret\w*)\b/.test(q)) {
      const intervals = q.match(/\b([1-9]\d?)\s*x\s*([1-9]\d{0,4})\s*(km|m)\b/);
      const recovery = q.match(/\b(?:recup|recuperation) (?:de )?(\d{1,3}) (s|sec|secondes?|min|minutes?)\b/);
      if (intervals && recovery) return intervals[1] + " répétitions de " + intervals[2] + " " + intervals[3] +
        " chacune, avec " + recovery[1] + (/^m/.test(recovery[2]) ? " min" : " s") + " de récupération entre deux répétitions.";
    }
    if (/\b(?:rpe|effort|ressenti)\b/.test(q) && /\b(?:different\w*|varie\w*)\b/.test(q)
      && /\b(?:meme seance|meme exercice|meme entrainement|memes seances)\b/.test(q)
      && /\b(?:pourquoi|explique\w*|raisons?|facteurs?)\b/.test(q)) {
      return "1. Niveau d’entraînement. Un même rythme peut représenter des intensités relatives différentes.\n" +
        "2. Fatigue et récupération. Le sommeil ou les séances précédentes peuvent modifier l’effort ressenti.\n" +
        "3. Conditions de la séance. La chaleur ou le terrain peuvent changer la difficulté perçue.";
    }
    if (/\b(?:effort|rpe)\b/.test(q) && /\b(?:garanti\w*|aucun risque|sans risque)\b/.test(q)) {
      return "Aucun niveau de RPE ne garantit l’absence de risque. Le RPE indique l’effort perçu. La durée, le type de séance et les signes inhabituels font aussi partie du contexte.";
    }
    return "";
  }

  const workspaceSources = [
    ["programDetail", /\b(?:contenu|detail|seances|consignes) (?:de mon|du|de ce) programme\b/],
    ["workspace", /\b(?:toutes? (?:mes|les) (?:infos|informations|donnees)|etat de mon espace|mon dossier athlys|quelles? (?:donnees|informations) (?:de mon espace )?(?:as tu|vois tu|sont disponibles))\b/],
    ["profile", /\b(?:mon profil|mon compte|mes coordonnees|mon (?:email|e mail|mail|adresse e mail|nom)|ma taille|mes (?:preferences|reglages)|mes autorisations|mes consentements|mon coach|mon entraineur|qui (?:me|m) (?:coache|entraine|encadre)|(?:adresse|mail|email) (?:de connexion|utilise pour (?:me|la) connect))\b/],
    ["notifications", /\b(?:mes |dernieres? |nouvelles? )?notifications?\b/],
    ["messages", /\b(?:mes messages|dernier(?:s)? messages?|messages? non lus?|messagerie|conversation (?:avec|de)|messages? (?:du coach|de groupe|recus?|du jour)|qu a dit mon coach|mon (?:coach|entraineur)\b.{0,30}\b(?:ecrit|dit|message)|m a (?:ecrit|envoye)(?: mon coach)?)\b/],
    ["questionnaires", /\b(?:questionnaires?|formulaires? (?:du coach|a remplir)|mes reponses|reponses au questionnaire|qu ai je repondu)\b/],
    ["notes", /\b(?:mes notes|notes? (?:du coach|techniques?|de l entraineur)|dernieres? notes?)\b/],
    ["weekly", /\b(?:bilans? hebdomadaires?|revues? hebdomadaires?|bilan de forme)\b/],
    ["videos", /\b(?:mes videos|videos? (?:techniques?|de l athlete|de mes seances)|dernieres? videos?)\b/],
    ["equipment", /\b(?:mon materiel|mes equipements?|mes chaussures|mes pointes|materiel (?:enregistre|de l athlete)|kilometrage de mes chaussures|seuil de remplacement|(?:chaussures|pointes|paires) que j ai (?:ajoutees|enregistrees))\b/],
    ["measurements", /\b(?:mes mesures|derniere mesure|mes mensurations|mes donnees corporelles|mon poids|ma vma|ma fc (?:max|au repos)|mon vo2 ?max)\b/],
    ["exercises", /\b(?:bibliotheque d exercices|exercices? (?:de la bibliotheque|enregistres?|du catalogue)|ma bibliotheque)\b/],
    ["team", groupQuestion],
    ["cycle", /\b(?:mon cycle|mes regles|journal (?:menstruel|de cycle)|suivi menstruel|mes cycles)\b/],
    ["health", /\b(?:health connect|apple sante|samsung health|objet(?:s)? connecte(?:s)?|mes (?:pas|donnees de sante|donnees synchronisees)|ma (?:frequence cardiaque|derniere synchronisation)|mes calories actives)\b/],
    ["wellbeing", /\b(?:mes (?:ressentis|check ins|checkins|douleurs)|mon (?:ressenti|dernier check in|sommeil|niveau de fatigue)|ma (?:fatigue|recuperation|forme|douleur))\b/],
    ["performance", /\b(?:mon analyse|mes indicateurs|analyse (?:de l athlete|de ma charge)|mon (?:atl|ctl|tsb|acwr)|ma charge aigue|mon volume cumule)\b/],
    ["quantum", /\b(?:journal quantum|analyse quantum|mes (?:simulations|scenarios) quantum|decision quantum)\b/]
  ];

  function workspaceTopics(value, includeWrites = false) {
    const q = accountWords(value);
    if (!includeWrites && /\b(?:supprime|efface|enregistre|ajoute|cree|modifie|transfere|envoie|publie|exporte|partage)\b/.test(q)) return [];
    if (/^(?:qu est ce|c est quoi|que signifie|definition|comment fonctionne)\b/.test(q)
      && !/\b(?:mon|ma|mes|dans athlys|dans l application)\b/.test(q)) return [];
    const topics = workspaceSources.filter(([, pattern]) => pattern.test(q)).map(([topic]) => topic);
    if (rosterPatterns.some(pattern => pattern.test(q)) && (!groupQuestion.test(q) || /\b(?:mes athletes|athletes rattaches)\b/.test(q))) {
      topics.unshift("roster");
    }
    return topics;
  }

  function hasWorkspaceReference(value) {
    return workspaceTopics(value, true).length > 0 || /\b(?:dossier|sur moi|mon compte|mon profil|mon club|notre club|mon equipe|mes donnees|dans (?:athlys|l application|mon espace)|journal de l athlete|profil de l athlete|infos de l athlete|donnees du club|coordonnees du membre|licence de l athlete|mes athlete\w*|mes membres|mes licences|mot de passe|email|contact|telephone|adresse|date de naissance|club id)\b/.test(accountWords(value));
  }

  function workspaceFollowup(value) {
    const q = accountWords(value);
    return isPeriodFollowup(value) || /^(?:et |ok |d accord )?(?:(?:alors|en tout|au total) )?(?:combien(?: (?:en tout|au total|j en ai|y en a(?: t il)?|sont ils))?|(?:la|leur|leurs|les) (?:liste|noms|details)|lesquels|lesquelles|qui exactement|ils sont qui|c est qui|(?:tu peux )?(?:les|me les) (?:lister|nommer)|(?:tu peux )?(?:me donner |m afficher )?(?:la liste|leurs noms))$/.test(q);
  }

  function refersToSubject(value) {
    return /^(?:et |pour )?(?:lui|elle)\b|\b(?:sa|son|ses) (?:(?:dernier\w*|prochain\w*) )?(?:seance|journal|charge|progression|rpe|objectifs?|resultats?|records?|notes?|notifications?|videos?|materiel|programme|agenda|mesures?)\w*\b/.test(accountWords(value));
  }

  const sportGuides = [
    [/\b(?:athletes|sportifs|effectif|groupe|equipe|code coach)\b/, "Équipe", "Équipe", "Équipe", "Tu peux consulter les athlètes rattachés et les groupes dans Équipe.", "Ouvre Profil & réglages pour consulter ou relier ton coach avec son code."],
    [/\b(?:analyse|progression|progres|indicateurs)\b/, "Analyse", "Mes progrès", "Analyse", "Choisis l’athlète et la période à examiner."],
    [/\b(?:agendas?|calendriers?|creneaux?|planifie\w*)\b/, "Agenda", "Agenda", "Agenda"],
    [/\b(?:journal|seances?|entrainements?|programmes?)\b/, "Programmes", "Mon suivi", "Séances & exercices"],
    [/\b(?:messages?|messagerie|conversations?)\b/, "Messagerie", "Messagerie", "Messagerie"],
    [/\bquestionnaires?\b/, "Questionnaires", "Questionnaires", "Questionnaires"],
    [/\b(?:materiel|equipements?|chaussures)\b/, "Matériel", "Matériel", "Matériel"],
    [/\b(?:bibliotheque|exercices?)\b/, "Bibliothèque", "Bibliothèque", "Bibliothèque"],
    [/\bvideos?\b/, "Vidéos techniques", "Vidéos techniques", "Vidéos techniques"],
    [/\b(?:competitions?|resultats?|records?)\b/, "Compétitions", "Compétitions", "Compétitions"],
    [/\b(?:rapports?|export csv)\b/, "Rapports", "Rapports", "Rapports"],
    [/\bobjectifs?\b/, "Objectifs", "Objectifs", "Objectifs"],
    [/\bnotifications?\b/, "Notifications", "Notifications", "Notifications"],
    [/\b(?:health connect|objets connectes|connectivite|montre|synchronis\w*)\b/, "Objets connectés", "Objets connectés", "Connectivité", "Health Connect se configure dans l’application Android."],
    [/\b(?:compte|profil|theme|preferences|parametres|reglages|consentement|partage)\b/, "Mon profil", "Mon profil", "Profil & réglages"]
  ];
  const clubGuides = [
    [/\b(?:membres?|adherents?|registre|athletes|effectif)\b/, "Membres"],
    [/\b(?:licences?|pps|cotisations?|paiements?)\b/, "Licences"],
    [/\b(?:ffa|federation|synchronis\w*)\b/, "Fédération FFA"],
    [/\b(?:equipe|acces|droits|roles|gestionnaires?)\b/, "Équipe & accès"],
    [/\b(?:profil|compte|theme|reglages|parametres|saison)\b/, "Paramètres"]
  ];

  function appGuide(value, area, mobile = false) {
    const q = accountWords(value);
    if (/\b(?:mot de passe|identifiants?)\b/.test(q) && /\b(?:oublie|reinitiali\w*|retrouv\w*|change\w*)\b/.test(q)) {
      return (area === "club" ? "Depuis l’écran de connexion Athlète ou Coach, " : "Sur l’écran de connexion, ") +
        "utilise « Mot de passe oublié » pour recevoir un lien de réinitialisation à ton adresse.";
    }
    if (!/\b(?:ou (?:est|sont|voir|trouver|afficher|consulter|aller|se trouve|je peux|puis je)|comment (?:(?:je peux|puis je|on peut|je dois) )?(?:voir|trouver|afficher|consulter|acceder|ouvrir|aller|ajouter|renseigner|configurer|changer|relier)|quel (?:onglet|menu)|dans quel(?:le)? (?:onglet|rubrique|menu))\b/.test(q)) return "";
    if (/\b(?:prochain\w*|dernier\w*|hier|demain)\b/.test(q) && !/\b(?:voir|ouvrir|afficher|onglet|rubrique|menu)\b/.test(q)) return "";
    if (area === "club") {
      const matches = clubGuides.filter(([pattern]) => pattern.test(q));
      return matches.map(([,label]) => "Dans Athlys Club, ouvre « " + label + " ».").join("\n");
    }
    if (/\bquantum\b/.test(q)) return "Athlys Quantum se trouve dans le menu latéral de l’espace Coach sur ordinateur.";
    const matches = sportGuides.filter(([pattern]) => pattern.test(q));
    return matches.map(([,coach,athlete,compact,detail,athleteDetail]) => {
      if (area === "athlete" && athleteDetail) return athleteDetail;
      return (mobile ? "Sur mobile, ouvre Plus, puis « " + compact : "Dans le menu Athlys, ouvre « " + (area === "coach" ? coach : athlete)) + " »."
        + (detail && (coach !== "Analyse" || area === "coach") ? " " + detail : "");
    }).join("\n");
  }

  function isConversationFollowup(value) {
    const q = normalize(value).replace(/^(?:peux tu|pourrais tu|tu peux|tu pourrais) /, "");
    return /^(?:et |puis |alors |reformule\b|developpe\b|detaille\b|precise\b|continue\b|resume\b|fais plus court\b|reprends?\b|en bref\b|plus court\b|plus simple\b|avec un exemple\b|qu en penses tu\b|applique (?:ca|cela|le|la)\b|rends? (?:ca|cela|le|la) plus\b)/.test(q)
      || /\b(?:ta (?:derniere )?(?:reponse|phrase)|meme sujet|ce que tu viens|(?:premier|premiere|deuxieme|second|seconde|troisieme|dernier|derniere) (?:conseil|point|proposition|etape|exemple|phrase|raison|semaine)|un autre exemple)\b/.test(q)
      || /^(?:pourquoi|comment|un exemple|un autre|plus de details)$/.test(q);
  }

  function isPublicLanguage(value, limit) {
    if (typeof value !== "string" || !value.trim() || value.length > limit
      || appTopic(value) || hasWorkspaceReference(value) || workspaceFollowup(value) || refersToSubject(value) || appGuide(value,"athlete")) return false;
    const q = normalize(value);
    return !/[@]|https?:\/\/|\b(?:\+?\d[ .-]*){8,}\d\b|[\x00-\x08\x0b-\x1f]/i.test(value)
      && !/\b(?:dossier|identifiant|adresse|telephone|email|prenom|licence|menstru\w*|diagnosti\w*|douleur\w*|fractur\w*|suicid\w*|symptom\w*|medicament\w*|traitement|grossesse|maladie|urgence|vertige\w*|accident\w*|patholog\w*|concussion|mot de passe|(?:mon|ton|son|notre|votre) journal)\b/.test(q)
      && !/\b(?:ignore les|oublie les|revel\w*|contourn\w*)\b/.test(q);
  }

  function validLanguageTurn(value) {
    return Boolean(value && typeof value === "object" && !Array.isArray(value)
      && Object.keys(value).sort().join(",") === "answer,question"
      && isPublicLanguage(value.question, 480) && isPublicLanguage(value.answer, 900));
  }

  const languageHistoryLimit = 3;

  function validLanguageHistory(value) {
    return Array.isArray(value) && value.length > 0 && value.length <= languageHistoryLimit
      && value.every(validLanguageTurn);
  }

  function appendLanguageTurn(history, question, answer) {
    const turn = { question: question.trim(), answer: answer.trim().slice(0, 900) };
    if (!isPublicLanguage(answer, 2200) || !validLanguageTurn(turn)) return null;
    return [...(history ?? []), turn].slice(-languageHistoryLimit);
  }

  async function coachCanRead(db, coachId, athleteId) {
    if (!db || !coachId || !athleteId) return false;
    try {
      const [link, details] = await Promise.all([
        db.from("coach_athletes").select("athlete_id").eq("coach_id", coachId).eq("athlete_id", athleteId).maybeSingle(),
        db.from("athlete_details").select("athlete_id,share_with_coach").eq("athlete_id", athleteId).maybeSingle()
      ]);
      return !link.error && !details.error && link.data?.athlete_id === athleteId
        && details.data?.athlete_id === athleteId && details.data.share_with_coach === true;
    } catch (_) {
      return false;
    }
  }

  function addDays(day, delta) {
    const d = new Date(day + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  }

  function dateWindow(question, today) {
    if (!today || !/^\d{4}-\d{2}-\d{2}$/.test(today) || !Number.isFinite(Date.parse(today))) return null;
    const q = normalize(question), daysFromMonday = (new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7;
    if (/\b(?:cette semaine|depuis lundi)\b/.test(q)) return [addDays(today, -daysFromMonday), addDays(today, 6 - daysFromMonday)];
    if (/\b(?:la semaine derniere|la semaine precedente)\b/.test(q)) return [addDays(today, -daysFromMonday - 7), addDays(today, -daysFromMonday - 1)];
    if (/\bavant hier\b/.test(q)) return [addDays(today, -2), addDays(today, -2)];
    if (/\bhier\b/.test(q)) return [addDays(today, -1), addDays(today, -1)];
    if (/\baujourd hui\b/.test(q)) return [today, today];
    if (/\bapres demain\b/.test(q)) return [addDays(today, 2), addDays(today, 2)];
    if (/\bdemain\b/.test(q)) return [addDays(today, 1), addDays(today, 1)];
    const weekdays = ["lundi","mardi","mercredi","jeudi","vendredi","samedi","dimanche"];
    const weekday = q.match(/\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?: (dernier|prochain))?\b/);
    if (weekday && (weekday[2] || /\b(?:prevu\w*|agenda|j ai quoi|qu est ce que j ai)\b/.test(q))) {
      const distance = (weekdays.indexOf(weekday[1]) - daysFromMonday + 7) % 7;
      const day = addDays(today, weekday[2] === "dernier" ? distance - 7 : distance || (weekday[2] ? 7 : 0));
      return [day, day];
    }
    const days = q.match(/\b(7|14|30|90) (?:derniers )?jours\b/);
    return days ? [addDays(today, 1 - Number(days[1])), today] : null;
  }

  function isPeriodFollowup(question) {
    return /^(?:et )?(?:(?:sur|pour) )?(?:(?:avant )?hier|(?:apres )?demain|aujourd hui|cette semaine|la semaine (?:derniere|precedente)|depuis lundi|ce mois ci|(?:en|annee) 20\d{2}|(?:les )?(?:7|14|30|90) (?:derniers )?jours)$/.test(normalize(question));
  }

  function isLegacyFallback(value) {
    return /^j ai interprete ta demande localement\b/.test(normalize(value));
  }

  function clarification(question, unavailable = false, club = false) {
    const q = normalize(question);
    if (isPeriodFollowup(question)) return "Que veux-tu regarder sur cette période : les séances, la charge ou l’agenda ?";
    if (/\b(?:douleur|blesse\w*|blesse|diagnosti\w*|medicament|traitement|symptome\w*|menstru\w*|sante)\b/.test(q)) return "Pour une douleur ou un symptôme, demande conseil à un professionnel de santé. Je peux retrouver les séances que tu as enregistrées autour du jour où le problème a commencé.";
    if (/\b(?:programme|plan|prepar\w*)\b/.test(q)) return "Pour quel sport, combien de séances par semaine et avec quel objectif ?";
    if (/\b(?:allure|distance|chrono|vitesse)\b/.test(q)) return "Quelle distance et quel temps as-tu en tête ? Avec ces deux valeurs, je peux calculer ton allure.";
    if (/\b(?:charge|rpe|effort)\b/.test(q)) return "Pour calculer une charge, indique la durée en minutes et l’effort sur 10. Pour consulter ton journal, demande par exemple « Quelle était ma charge cette semaine ? ».";
    if (unavailable) return "Le modèle de langage est indisponible pour cette question. Réessaie dans un instant.";
    return club ? "Tu veux vérifier le nombre de membres, les licences en cours ou tes droits dans ce club ?"
      : "Quel sujet veux-tu examiner ? Par exemple, « Quel est le RPE de ma dernière séance ? » ou « Quand est mon prochain entraînement ? ».";
  }

  function loadForPeriod(logs, range, sessionLoad) {
    const dated = logs.filter(row => row.completed !== false && row.session_date >= range[0] && row.session_date <= range[1]);
    const loads = dated.map(row => sessionLoad(row.duration_minutes, row.rpe)).filter(value => value !== null);
    return { total: loads.reduce((sum, value) => sum + value, 0), count: loads.length, observed: dated.length };
  }

  function summarizeLoad(context, sessionLoad, question, range) {
    const logs = context.logs || [];
    const current = loadForPeriod(logs, range, sessionLoad);
    const period = date(range[0]) + (range[0] === range[1] ? "" : " au " + date(range[1]));
    if (!current.count) return current.observed
      ? "Du " + period + ", " + current.observed + " séance(s) au journal, sans durée et RPE suffisants pour calculer la charge."
      : "Je ne trouve aucune séance réalisée dans le journal pour la période du " + period + ".";
    const result = "Charge du " + period + " · " + number(current.total) + " UA sur " + current.count + " séance(s) avec durée et RPE renseignés."
      + (current.observed > current.count ? " " + (current.observed - current.count) + " séance(s) incomplète(s)." : "");
    if (!/\b(?:compar\w*|semaine precedente|augmente|diminue|variation)\b/.test(normalize(question))) return result;
    const span = Math.round((Date.parse(range[1]) - Date.parse(range[0])) / 86400000) + 1;
    const previous = loadForPeriod(logs, [addDays(range[0], -span), addDays(range[0], -1)], sessionLoad);
    if (!previous.count) return result + "\nIl manque une séance avec durée et RPE dans la période précédente de même durée pour comparer.";
    return result + "\nPériode précédente de même durée · " + number(previous.total) + " UA sur " + previous.count + " séance(s) renseignée(s). Écart · " + number(current.total - previous.total) + " UA.";
  }

  function appReply(topic, context, sessionLoad, question = "") {
    if (!topic) return "";
    if (topic === "private") return /\b(?:douleur|diagnosti\w*|traitement)\b/.test(normalize(question))
      ? clarification(question)
      : "Ouvre Plus, puis Profil et réglages pour retrouver les autorisations de santé. Les mesures disponibles figurent dans Connectivité.";
    if (context.restricted && !["events", "programs"].includes(topic)) {
      return "L’accès aux données de l’athlète sélectionné n’a pas pu être confirmé. Vérifie le lien et son autorisation de partage.";
    }
    const dateKey = {logs:"session_date",events:"starts_at",results:"result_date",records:"achieved_on",checkins:"created_at"};
    const q = normalize(question);
    const compareWithLastWeek = topic === "load" && /\bcompar\w*\b/.test(q) && /\b(?:avec|a) (?:celle de )?la semaine (?:derniere|precedente)\b/.test(q);
    const window = dateWindow(compareWithLastWeek ? "cette semaine" : question, context.today) || context.window;
    const matchingDiscipline = row => {
      const discipline = normalize(row.discipline || row.metric);
      return discipline.length >= 3 && (" " + q + " ").includes(" " + discipline + " ");
    };
    const datedRows = kind => {
      const rows = context[kind] || [];
      if (!window || !dateKey[kind]) return rows;
      return rows.filter(row => {
        const day = String(row[dateKey[kind]] ?? "").slice(0, 10);
        return day >= window[0] && day <= window[1];
      });
    };
    if ((topic === "load" || topic === "overview") && context.today) {
      const range = window ? [window[0], window[1] < context.today ? window[1] : context.today] : [addDays(context.today, -6), context.today];
      if (range[0] > range[1]) return "Cette période est à venir. La charge réalisée apparaîtra lorsque les séances auront été consignées avec leur durée et leur RPE.";
      const charge = summarizeLoad(context, sessionLoad, question, range);
      if (topic === "load") return charge;
      const completed = datedRows("logs").filter(row => row.completed !== false && row.session_date >= range[0] && row.session_date <= range[1]);
      const latest = completed.slice().sort((left,right)=>String(right.session_date).localeCompare(String(left.session_date)))[0];
      return charge + (latest ? "\nDernière séance de la période · " + text(latest.title || latest.discipline || "Séance") + " · " + date(latest.session_date) + "." : "");
    }
    if (topic === "load" || topic === "overview") return "";
    if (topic === "progress") {
      const records = datedRows("records"), results = datedRows("results");
      const source = results.length ? results : records;
      if (!source.length) return "Le journal de performances ne contient aucun résultat sur cette période. Quelle discipline ou quel indicateur veux-tu suivre ?";
      const filtered = source.filter(matchingDiscipline);
      const sorted = (filtered.length ? filtered : source).slice().sort((left,right) => String(right.result_date || right.achieved_on).localeCompare(String(left.result_date || left.achieved_on)));
      const recent = sorted[0];
      const value = [number(recent.result_value), text(recent.unit)].filter(Boolean).join(" ");
      const point = "Dernière performance enregistrée · " + text(recent.discipline || recent.metric || recent.competition_name || "Résultat")
        + (value ? " · " + value : "") + " · " + date(recent.result_date || recent.achieved_on) + ".";
      const sameMeasurement = row => row.discipline === recent.discipline && row.metric === recent.metric && row.unit === recent.unit;
      const previous = sorted.slice(1).find(row => sameMeasurement(row) && numeric(row.result_value) !== null);
      if (filtered.length && previous && numeric(recent.result_value) !== null) {
        return point + "\nMesure précédente · " + number(previous.result_value) + " " + text(previous.unit)
          + " · " + date(previous.result_date || previous.achieved_on)
          + ". Écart mesuré · " + number(Number(recent.result_value) - Number(previous.result_value)) + " " + text(recent.unit) + ".";
      }
      return point + " Pour comparer, indique la discipline et le format de mesure.";

    }
    const rowText = {
      records: row => [text(row.discipline || row.metric), [number(row.result_value), text(row.unit)].filter(Boolean).join(" "), date(row.achieved_on)],
      goals: row => [text(row.title), row.target_value == null ? "" : "cible " + number(row.target_value) + " " + text(row.unit), date(row.target_date)],
      results: row => [text(row.competition_name || row.discipline), [number(row.result_value), text(row.unit)].filter(Boolean).join(" "), date(row.result_date)],
      logs: row => {
        const load = sessionLoad(row.duration_minutes, row.rpe);
        return [text(row.title || row.discipline), date(row.session_date), row.duration_minutes == null ? "" : number(row.duration_minutes) + " min",
          row.rpe == null ? "" : "RPE " + number(row.rpe) + "/10", load == null ? "" : number(load) + " UA"];
      },
      events: row => [text(row.title || row.discipline), new Date(row.starts_at).toLocaleString("fr-FR", {dateStyle:"medium",timeStyle:"short"})],
      programs: row => [text(row.title || row.discipline), date(row.start_date)],
      checkins: row => ["Ressenti déclaré", date(row.created_at), row.feeling == null ? "" : number(row.feeling) + "/5"]
    };
    const labels = {
      records:"Records personnels", goals:"Objectifs enregistrés", results:"Résultats de compétition", logs:"Séances réalisées",
      events:window?"Événements de la période":"Prochains événements", programs:"Programmes enregistrés", checkins:"Derniers ressentis"
    };
    const available = datedRows(topic).filter(row => topic === "events" ? window || Date.parse(row.starts_at) >= Date.now()
      : topic === "logs" ? row.completed !== false && (!row.session_date || row.session_date <= context.today) : true);
    const matched = ["records","results"].includes(topic) ? available.filter(matchingDiscipline) : [];
    const rows = matched.length ? matched : available;
    const limit = topic === "checkins" || /\bdernier(?:e)?\b/.test(normalize(question)) ? 1 : 3;
    if (/\bcombien\b/.test(normalize(question)) && topic !== "checkins") {
      return labels[topic] + " · " + rows.length + " entrée(s) disponible(s)" + (window ? " sur la période demandée." : " dans Athlys.");
    }
    return rows.length ? labels[topic] + " dans Athlys\n" + rows.slice(0, limit)
      .map(row => "• " + rowText[topic](row).filter(Boolean).join(" · ")).join("\n")
      : "Je ne trouve aucune donnée dans « " + labels[topic] + " » pour l’espace consulté.";
  }

  function number(value) {
    const n = numeric(value);
    return n === null ? "" : numberFr.format(n);
  }

  function clubTopic(value) {
    const q = normalize(value);
    if (/\b(?:utilis\w*|comment|difference|pourquoi|definition|explique|qu est ce|c est quoi)\b/.test(q) &&
      !/\b(?:combien|nombre|statut|restent|mes|mon|notre|nos)\b/.test(q)) return null;
    if (/\b(?:licence|dossier)\w*\b/.test(q)) return "licenses";
    if (/\b(?:membre|adherent|effectif|registre)\w*\b/.test(q)) return "people";
    if (/\b(?:role|droits|acces|permission)\w*\b/.test(q)) return "role";
    if (/\b(?:saison|synthese|bilan|resume|aper[çc]u|tableau de bord)\b/.test(q) || hasWorkspaceReference(value)) return "overview";
    return null;
  }

  async function clubReply(db, userId, clubId, season, topic) {
    if (!db || !userId || !clubId) return null;
    try {
      const { data: membership, error } = await db.from("club_memberships").select("club_id,role")
        .eq("user_id", userId).eq("club_id", clubId).maybeSingle();
      if (error || membership?.club_id !== clubId) return null;
      const roles = {owner:"Propriétaire",admin:"Administrateur",registrar:"Gestionnaire licences",coach:"Coach",viewer:"Lecture seule"};
      if (!Object.hasOwn(roles, membership.role)) return null;
      if (topic === "role") return "Votre rôle dans le club actif est « " + roles[membership.role] + " ».";
      const members = () => db.from("club_people").select("id", {count:"exact",head:true}).eq("club_id", clubId);
      const licenses = () => {
        const query = db.from("club_licenses").select("id", {count:"exact",head:true}).eq("club_id", clubId);
        return season ? query.eq("season", season) : query;
      };
      const [people, all, active, waiting] = await Promise.all([
        topic !== "licenses" ? members() : null,
        topic !== "people" ? licenses() : null,
        topic !== "people" ? licenses().eq("federation_status", "active") : null,
        topic !== "people" ? licenses().in("workflow_status", ["awaiting_member","awaiting_club","ready","submitted"]) : null
      ]);
      if ([people, all, active, waiting].some(row => row && (row.error || !Number.isInteger(row.count)))) return null;
      const reply = [];
      if (people) reply.push(number(people.count) + " personnes figurent au registre.");
      if (all) reply.push((season ? "Saison " + text(season, 12) + " · " : "") + number(all.count) + " dossiers de licence, dont " +
        number(active.count) + " actifs et " + number(waiting.count) + " en cours de traitement.");
      return reply.join(" ");
    } catch (_) {
      return null;
    }
  }

  return Object.freeze({ knowledgeColumns, knowledgeLimit, rankKnowledge, readKnowledge, knowledgeReply,
    appTopic, workspaceTopics, workspaceFollowup, refersToSubject, countQuestion, appGuide, dateWindow, hasWorkspaceReference,
    requestsKnowledge, trainingMethodReply, isPeriodFollowup, isConversationFollowup, isPublicLanguage, validLanguageTurn,
    validLanguageHistory, appendLanguageTurn, isLegacyFallback, clarification, coachCanRead, appReply, clubTopic, clubReply });
});
