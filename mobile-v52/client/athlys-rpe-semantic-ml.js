/* Athlys RPE Semantic ML v11 — on-device, no network, no medical claim.
 * Multimodal text+numeric individualized kernel regression with prequential gating.
 * Actual RPE never enters same-session features. Optional local LM is untrusted.
 */
(function(root,factory) {
 "use strict";var api=factory();if(typeof module==="object"&&module.exports)module.exports=api;
 if(root)root.AthlysRPESemanticML=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 var VERSION="athlys-rpe-semantic-ml-1.0.0";
 function number(v){if(v===undefined||v===null||v==="")return null;var n=Number(String(v).replace(",","."));return Number.isFinite(n)?n:null}
 function clamp(x,a,b){return Math.max(a,Math.min(b,x))}
 function norm(s){return String(s||"").slice(0,4096).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim()}
 function modality(s){
  if(/\b(repos|rest day|recuperation active|mobilite|stretching|etirements)\b/.test(s))return "recovery";
  if(/\b(perche|pole vault|haies?|hurdles?|sauts?|jumps?|triple saut|longueur|hauteur|plyom|bondissements)\b/.test(s))return "power";
  if(/\b(lancer|javelot|disque|marteau|shot put|poids|musculation|squat|deadlift|strength|force|renforcement)\b/.test(s))return "strength";
  if(/\b(sprint|accelerations?|vitesse|maximale)\b/.test(s))return "speed";
  if(/\b(intervalles?|fractionne|repetitions?|intervals?|fartlek|vma|series?)\b/.test(s))return "interval";
  if(/\b(200 m|100 m|60 m|400 m)\b/.test(s))return "speed";
  if(/\b(footing|endurance|aerobie|jogging|long run|course continue|marche athletique|cross|trail|seuil|tempo)\b/.test(s))return "endurance";
  return "unknown";
 }
 function seconds(value,unit){
  var n=number(value);if(n===null||n<0)return null;
  return n*(String(unit||"").toLowerCase().startsWith("m")?60:1);
 }
 // Structured subset of training grammar. Unknown pace or rest conventions never yield a guessed duration.
 function parseSessionAst(text){
  var raw=String(text||"").slice(0,4096),s=norm(raw);
  var blocks=[],masked=s.split(""),nestedCount=0,invalidNested=false;
  var nested=/\b(\d{1,2})\s*(?:x|×)\s*\(\s*(\d{1,2})\s*(?:x|×)\s*(\d{1,5}(?:[.,]\d+)?)\s*(km|kilometres?|metres?|m)\b([^)]{0,256})\)/g,m;
  function append(rounds,reps,dist,unit,from,to,part){
   var d=number(dist)*(String(unit).startsWith("k")?1000:1),total=rounds*reps;
   if(!Number.isFinite(d)||rounds<1||reps<1||total>100||d<10||d>50000||total*d>100000)return false;
   var rest=String(part||"").match(/\br\s*[:=]\s*(\d{1,3}(?:[.,]\d+)?)\s*(s|sec(?:ondes?)?|min(?:utes?)?)\b/i);
   var intra=rest?seconds(rest[1],rest[2]):null;
   if(intra!==null&&(intra<5||intra>3600))intra=null;
   blocks.push(Object.freeze({type:"repetition_block",rounds:rounds,repetitionsPerRound:reps,
    repetitions:total,distancePerRepM:d,totalDistanceM:total*d,
    intraRecoverySeconds:intra,normalizedStart:from,normalizedEnd:to}));
   return true;
  }
  while((m=nested.exec(s))&&blocks.length<16){
   nestedCount++;
   if(append(Number(m[1]),Number(m[2]),m[3],m[4],m.index,nested.lastIndex,m[5]))
    for(var k=m.index;k<nested.lastIndex;k++)masked[k]=" ";
   else invalidNested=true;
  }
  // Never count an inner 5×300 m as the complete volume of an unclosed 2×(5×300 m group.
  var nestedStarts=(s.match(/\b\d{1,2}\s*(?:x|×)\s*\(/g)||[]).length;
  var ambiguous=nestedStarts>nestedCount||invalidNested;
  if(!ambiguous){
   var simple=/\b(\d{1,2})\s*(?:x|×|fois)\s*(\d{1,5}(?:[.,]\d+)?)\s*(km|kilometres?|metres?|m)\b/g;
   var flat=masked.join("");
   while((m=simple.exec(flat))&&blocks.length<16)
    append(1,Number(m[1]),m[2],m[3],m.index,simple.lastIndex,"");
  }
  var intraRaw=raw.match(/(?:^|[\s,;(])r\s*[:=]\s*(\d{1,3}(?:[.,]\d+)?)\s*(s|sec(?:ondes?)?|min(?:utes?)?)\b/);
  var betweenRaw=raw.match(/(?:^|[\s,;)])R\s*[:=]\s*(\d{1,3}(?:[.,]\d+)?)\s*(s|sec(?:ondes?)?|min(?:utes?)?)\b/);
  var generic=s.match(/\b(?:recuperation|recup|repos entre|rest between)\s*(?::|de)?\s*(\d{1,3}(?:[.,]\d+)?)\s*(sec(?:ondes?)?|s|min(?:utes?)?)\b/);
  var intra=intraRaw?seconds(intraRaw[1],intraRaw[2]):generic?seconds(generic[1],generic[2]):null;
  var between=betweenRaw?seconds(betweenRaw[1],betweenRaw[2]):null;
  if(intra!==null&&(intra<5||intra>3600))intra=null;
  if(between!==null&&(between<5||between>3600))between=null;
  var cool=s.match(/\b(\d{1,3}(?:[.,]\d+)?)\s*min(?:utes?)?\s*(?:de\s*)?(?:retour au calme|cooldown|cool down)\b/)
    ||s.match(/\b(?:retour au calme|cooldown|cool down)\s*(?::|de)?\s*(\d{1,3}(?:[.,]\d+)?)\s*min(?:utes?)?\b/);
  var cooldown=cool?seconds(cool[1],"min"):null;
  if(cooldown!==null&&cooldown>7200)cooldown=null;
  var volume=blocks.reduce((n,b)=>n+b.totalDistanceM,0);
  var reps=blocks.reduce((n,b)=>n+b.repetitions,0);
  return Object.freeze({schema:"athlys-session-ast-v1",status:ambiguous?"ambiguous":"parsed",
   blocks:Object.freeze(ambiguous?[]:blocks),workDistanceM:ambiguous?null:volume||null,
   repetitions:ambiguous?null:reps||null,intraRecoverySeconds:intra,
   betweenBlocksRecoverySeconds:between,cooldownSeconds:cooldown,
   durationSeconds:null,durationStatus:"unknown_without_speed_and_rest_convention"});
 }
 function extract(text){
  var s=norm(text),ast=parseSessionAst(text),notes=[],intervals=ast.blocks.map(function(b){
   return {reps:b.repetitions,distanceM:b.distancePerRepM,rounds:b.rounds,
    repetitionsPerRound:b.repetitionsPerRound};
  });
  var metres=ast.workDistanceM||0,repTotal=ast.repetitions||0;
  var recoverySec=ast.intraRecoverySeconds;
  var pct=s.match(/\b(?:a|@|intensite|allure|vma)\s*:?\s*(\d{2,3}(?:[.,]\d+)?)\s*%/);
  var intensityPct=pct?number(pct[1]):null;
  if(intensityPct!==null&&(intensityPct<30||intensityPct>120))intensityPct=null;
  var planned=s.match(/\b(?:rpe (?:prevu|cible|planifie|objectif)|intensite cible)\s*(?::|=)?\s*(\d{1,2}(?:[.,]\d+)?)(?:\s*\/\s*10)?\b/);
  var plannedRpe=planned?number(planned[1]):null;
  if(plannedRpe!==null&&(plannedRpe<1||plannedRpe>10))plannedRpe=null;
  var kind=modality(s);
  var explicit=intervals.length+(recoverySec!==null?1:0)+(intensityPct!==null?1:0)+(kind!=="unknown"?1:0);
  if(ast.status==="ambiguous")notes.push("Répétitions imbriquées ambiguës : vérification manuelle requise, aucun volume déduit.");
  if(explicit===0)notes.push("Description insuffisante pour des caractéristiques sportives spécifiques.");
  return Object.freeze({version:VERSION,modality:kind,intervals:intervals,ast:ast,
   workDistanceM:metres||null,repetitions:repTotal||null,
   recoverySeconds:recoverySec,betweenBlocksRecoverySeconds:ast.betweenBlocksRecoverySeconds,
   cooldownSeconds:ast.cooldownSeconds,intensityPercent:intensityPct,
   explicitlyPlannedRpe:plannedRpe,featureCount:explicit,notes:notes,
   features:[metres?Math.log1p(metres)/12:null,repTotal?Math.log1p(repTotal)/5:null,
    recoverySec!==null?Math.log1p(recoverySec)/8:null,intensityPct!==null?intensityPct/100:null]});
 }

 function sessionText(x){
  if(!x)return "";
  var content=x.content||{};
  // Canonical original text avoids counting the same prescription twice through title/blocks.
  return String(x.source_text||content.instructions||content.source_text||[x.title,...(Array.isArray(x.blocks)?x.blocks:[]).map(b=>typeof b==="string"?b:b&&b.text)].filter(Boolean).join(" ")).slice(0,4096);
 }
 function historySamples(input,asOf){
  var table=Object.create(null);
  (input.programSessions||[]).forEach(x=>{if(x&&x.id&&(!x.athlete_id||x.athlete_id===input.athleteId))table[String(x.id)]=x});
  var results=[];
  (input.history||[]).forEach(x=>{
    if(!x||x.completed!==true)return;
    if(input.athleteId&&x.athlete_id!==input.athleteId)return;
    var date=String(x.session_date||x.date||"").slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>=asOf)return;
    var actual=number(x.rpe),d=number(x.duration_minutes);
    if(actual===null||actual<1||actual>10||d===null||d<1||d>900)return;
    var linked=x.program_session_id?table[String(x.program_session_id)]:null;
    var planned=linked?number(linked.planned_rpe??linked.intensity):number(x.metrics&&x.metrics.planned_rpe);
    if(planned===null||planned<1||planned>10)return;
    var phrase=sessionText(linked)||String(x.title||""); // no post-session notes
    results.push({date,rpe:actual,planned,duration:d,semantic:extract(phrase),sport:norm(x.discipline||linked&&linked.discipline||"")});
  });
  return results.sort((a,b)=>a.date.localeCompare(b.date));
 }
 function analog(sample,query){
  if(query.sport&&sample.sport&&query.sport!==sample.sport)return 0;
  var ratio=sample.duration/query.duration;
  if(ratio<.6||ratio>1.7)return 0;
  if(Math.abs(sample.planned-query.planned)>2)return 0;
  var a=sample.semantic,b=query.semantic;
  if(a.modality!=="unknown"&&b.modality!=="unknown"&&a.modality!==b.modality)return 0;
  // Learned similarity: conditional kernel weights, not a fixed "RPE" inferred from adjectives.
  var score=Math.exp(-1.5*Math.abs(Math.log(ratio))-1.1*Math.abs(sample.planned-query.planned));
  if(a.modality===b.modality&&a.modality!=="unknown")score*=1.8;
  for(var i=0;i<4;i++){
    var av=a.features[i],bv=b.features[i];
    if(av!==null&&bv!==null)score*=Math.exp(-2.5*Math.abs(av-bv));
  }
  return score;
 }
 function weightedEstimate(rows,query,previous){
  var weights=rows.map(s=>({weight:analog(s,query),residual:s.rpe-s.planned})).filter(s=>s.weight>.03);
  if(weights.length<6)return null;
  var total=weights.reduce((s,x)=>s+x.weight,0);
  if(total<2.5)return null;
  // Weighted Huber M-estimator (iterated), robust to noisy subjective responses.
  var bias=weights.reduce((s,x)=>s+x.weight*x.residual,0)/total;
  for(var iter=0;iter<5;iter++){
    var nom=0,den=0;for(const x of weights){var r=Math.abs(x.residual-bias);
      var robust=x.weight*Math.min(1,1.5/Math.max(.0001,r));
      nom+=robust*x.residual;den+=robust;
    }bias=nom/den;
  }
  // Small samples shrink strongly towards known baseline rather than overfitting.
  return {predicted:clamp(query.planned+bias*total/(total+8),1,10),count:weights.length,effective:total,bias};
 }
 function priorV1(rows,query){
  var selected=rows.filter(x=>Math.abs(x.planned-query.planned)<=1.5
   &&x.duration/query.duration>=.75&&x.duration/query.duration<=1.33
   &&(!query.sport||!x.sport||query.sport===x.sport));
  if(selected.length<4)return query.planned;
  var ordered=selected.map(x=>x.rpe-x.planned).sort((x,y)=>x-y);
  var mid=ordered[Math.floor((ordered.length-1)/2)];
  return clamp(query.planned+mid*selected.length/(selected.length+8),1,10);
 }
 function prequentialGate(samples,query,legacy){
  if(samples.length<14)return {ready:false,reason:"less_than_14_paired_sessions"};
  var valid=[],start=Math.max(10,Math.floor(samples.length*.72));
  // Every target in the gate uses only earlier sessions. Current session is never included.
  for(var i=start;i<samples.length;i++){
    var candidate=samples[i],p=weightedEstimate(samples.slice(0,i),{planned:candidate.planned,
      duration:candidate.duration,semantic:candidate.semantic,sport:candidate.sport});
    if(p)valid.push({actual:candidate.rpe,baseline:priorV1(samples.slice(0,i),{planned:candidate.planned,duration:candidate.duration,sport:candidate.sport}),model:p.predicted});
  }
  if(valid.length<5)return {ready:false,reason:"too_few_walk_forward_comparisons"};
  var maeBase=valid.reduce((s,x)=>s+Math.abs(x.actual-x.baseline),0)/valid.length;
  var maeModel=valid.reduce((s,x)=>s+Math.abs(x.actual-x.model),0)/valid.length;
  var coverBase=valid.filter(x=>Math.abs(x.actual-x.baseline)<=2).length/valid.length;
  var coverModel=valid.filter(x=>Math.abs(x.actual-x.model)<=2).length/valid.length;
  return {ready:maeModel<=maeBase-.05&&coverModel>=coverBase,
    reason:maeModel<=maeBase-.05&&coverModel>=coverBase?"walk_forward_pass":"walk_forward_no_gain",
    evaluated:valid.length,maeBase:+maeBase.toFixed(3),maeText:+maeModel.toFixed(3),
    coverBase:+coverBase.toFixed(3),coverText:+coverModel.toFixed(3)};
 }
 function enhance(input,base){
  var text=sessionText(input.session)||String(input.sessionText||input.text||"");
  var semantic=extract(text);
  var verifiedModality=String(input.session&&input.session.verifiedLmModality||"");
  var verifiedEvidence=norm(input.session&&input.session.verifiedLmEvidence||"");
  if(semantic.modality==="unknown"&&["speed","interval","power","strength","endurance","recovery"].includes(verifiedModality)
     &&verifiedEvidence.length>=4&&norm(text).includes(verifiedEvidence))
    semantic=Object.freeze(Object.assign({},semantic,{modality:verifiedModality,featureCount:semantic.featureCount+1}));
  var unchanged=reason=>Object.freeze(Object.assign({},base,{textModel:VERSION,
    semantic:{modality:semantic.modality,workDistanceM:semantic.workDistanceM,
      repetitions:semantic.repetitions,recoverySeconds:semantic.recoverySeconds,
      intensityPercent:semantic.intensityPercent,featureCount:semantic.featureCount},
    textEvidence:"not-externally-validated",textModelStatus:reason}));
  if(!base||base.status!=="ok"||semantic.featureCount===0)return unchanged("no_verified_text_features");
  var target=number(input.plannedRpe),duration=number(input.durationMinutes);
  if(target===null||duration===null)return unchanged("missing_coach_target_or_duration");
  if(!input.athleteId||typeof input.athleteId!=="string")return unchanged("missing_athlete_scope");
  var asOf=String(input.asOf||input.session?.planned_date||new Date().toISOString()).slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(asOf))return unchanged("invalid_prediction_date");
  var samples=historySamples(input,asOf),q={planned:target,duration,semantic,sport:norm(input.sport||"")};
  var close=samples.filter(x=>analog(x,q)>.03);
  if(close.length<12)return unchanged("insufficient_matched_sessions");
  var gate=prequentialGate(samples,q,base);
  if(!gate.ready)return Object.freeze(Object.assign({},unchanged(gate.reason),{textGate:gate}));
  var pred=weightedEstimate(close,q);
  if(!pred)return unchanged("insufficient_effective_sample");
  var p=+pred.predicted.toFixed(2);
  // Calibration is local & exploratory. No 95% assurance, no injury prediction.
  return Object.freeze(Object.assign({},base,{method:"athlys-rpe-text-kernel-v11",
    projectedRpe:p,projectedLoadAU:+(p*duration).toFixed(2),
    sampleCount:Math.max(base.sampleCount||0,pred.count),textModel:VERSION,textModelStatus:"personalized_gate_passed",
    textEvidence:"local-walk-forward-only-not-external",
    textGate:gate,semantic:{modality:semantic.modality,workDistanceM:semantic.workDistanceM,
      repetitions:semantic.repetitions,recoverySeconds:semantic.recoverySeconds,intensityPercent:semantic.intensityPercent,
      featureCount:semantic.featureCount},
    personalized:true,confidence:"limited",
    // Do not reuse v1 exploratory interval after changing point prediction.
    projectedRpeInterval:null,projectedLoadIntervalAU:null,
    uncertaintyLabel:"Aucun intervalle statistique calibré pour le modèle texte.",
    interpretation:"Régression par analogies de séances textuelles, validée uniquement sur l'historique de cet athlète. L'entraîneur décide."}));
 }
 function safeLocalText(text){
  var s=String(text||"");
  return s.length>0&&s.length<=1000&&!/@|https?:\/\/|\b\d{9,}\b/i.test(s)
    &&!/\b(?:sant[eé]|douleur|blessure|cycle|diagnostic|adresse|telephone|identifiant)\b/i.test(s);
 }
 async function enrichWithLocalLM(text,adapter,signal){
  var deterministic=extract(text);
  if(!safeLocalText(text)||!adapter||typeof adapter.generate!=="function")
    return {semantic:deterministic,modelUsed:false,reason:"local_model_unavailable_or_sensitive"};
  var prompt='Session sportive, extrais UNIQUEMENT une catégorie parmi speed, interval, power, strength, endurance, recovery, unknown. Réponds JSON {"modality":"...","evidence":"citation exacte du texte"}. Aucun RPE. Texte: '+text;
  var raw=String(await adapter.generate(prompt,signal)).slice(0,2000);
  var match=raw.match(/\{[^{}]{5,400}\}/);if(!match)return {semantic:deterministic,modelUsed:false,reason:"invalid_json"};
  var candidate;try{candidate=JSON.parse(match[0])}catch{return {semantic:deterministic,modelUsed:false,reason:"invalid_json"}}
  var allowed=["speed","interval","power","strength","endurance","recovery","unknown"];
  // The LM is a contextual hint; never override quantitative facts or ungrounded category.
  var evidence=norm(candidate.evidence),source=norm(text);
  if(!allowed.includes(candidate.modality)||evidence.length<4||!source.includes(evidence))
    return {semantic:deterministic,modelUsed:false,reason:"ungrounded_candidate"};
  if(deterministic.modality!=="unknown"&&candidate.modality!==deterministic.modality)
    return {semantic:deterministic,modelUsed:false,reason:"contradiction"};
  return {semantic:Object.freeze(Object.assign({},deterministic,{modality:candidate.modality})),
    modelUsed:true,reason:"grounded_local_lm_classification",evidence:String(candidate.evidence).slice(0,100)};
 }
 const linguistic=(function linguisticEngine(){
 const roles=["work","warmup","cooldown","recovery","goal","constraint","reference","context","unknown"];
 const states=["required","conditional","alternative","negated","context","unknown"];
 const modalities=["speed","interval","endurance","strength","power","recovery","technical","unknown"];
 const schema="athlys-flm-linguistic-v1";
 const cue=/\b(?:si|sinon|selon|sauf|eviter|sans|pas de|ne pas|ne plus|interdit|ou|if|unless|avoid|without|instead|or|depending|do not|not|no)\b|\bne\b[^.;\n]{0,80}\bpas\b|\b(?:a proscrire|a defaut|au cas ou|a condition que|sous reserve|pourvu que|en cas de|a la place|remplace|mais|provided|off limits|prohibited|forbidden|in case|subject to|substitute|otherwise|but)\b/i;
 const ref=/\b(?:idem|identique a|comme (?:hier|la semaine|mardi|lundi|vendredi|jeudi|mercredi|samedi|dimanche)|meme (?:seance|travail|protocole)|same as|as before|repeat (?:previous|(?:the )?session)|repeter (?:la )?seance|reprends? (?:la )?seance|reprise de la seance)\b/i;
 // Guard unresolved historical references; never infer their training load.
 const historicalReference=/\b(?:reprends?|reproduis|repete|repars|calque|recopie|utilise|suis|repeat|reproduce|follow|use|match|copy)\b[^.!?;\n]{0,95}\b(?:precedent(?:e|es|s)?|preceding|previous|last (?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|hier|yesterday|avant-derniere|semaine derniere|mois dernier|(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) dernier)\b|\b(?:meme contenu|meme programme|same routine|same workout)\b/i;
 const isReference=e=>ref.test(e)||historicalReference.test(e);
 function plain(s){return s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();}
 function safe(s){return typeof s==="string"&&s.length<=4096&&!/[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/|\b\d{9,}\b|\b(?:adresse|telephone|identifiant|diagnostic|blessure|douleur)\b/i.test(plain(s));}
 function split(s){
   // No mid-sentence truncation. Oversized unbroken sentences are reported unresolved.
   const ranges=[];let i=0;
   for(const m of s.matchAll(/[\n;]+|[.!?](?=\s|$)/g)){const e=m.index+m[0].length;if(s.slice(i,e).trim())ranges.push([i,e]);i=e;}
   if(s.slice(i).trim())ranges.push([i,s.length]);
   const chunks=[];for(const [start,end] of ranges){const prev=chunks[chunks.length-1];if(prev&&end-prev.start<=420&&prev.end-prev.start<=420)prev.end=end;else chunks.push({start,end});}
   return chunks;
 }
 function validate(source,report){
   if(typeof source!=="string"||source.length>4096||!report||report.schema!==schema||!Array.isArray(report.clauses)||!report.clauses.length||report.clauses.length>96)return null;
   // Persisted reports must be bound to the complete original prescription.
   if(report.sourceText!==undefined&&report.sourceText!==source)return null;
   if(report.failedChunks!==undefined&&(!Number.isInteger(report.failedChunks)||report.failedChunks<0||report.failedChunks>4096))return null;
   const clauses=[];let last=0;
   for(const c of report.clauses){
     if(!c||!Number.isInteger(c.start)||!Number.isInteger(c.end)||c.start<last||c.end<=c.start||c.end>source.length||c.evidence!==source.slice(c.start,c.end)||!roles.includes(c.role)||!states.includes(c.state)||!modalities.includes(c.modality))return null;
     // Evidence grounding is not semantic proof. Never promote explicit conditional/negative markers.
     const e=plain(c.evidence);
     const reference=isReference(e);
     const ambiguous=cue.test(e)||reference;
     const state=reference&&c.state==="required"?"unknown":ambiguous&&c.state==="required"?"unknown":c.state;
     const role=reference?"reference":c.role;
     // A known reference is not an identified sporting modality until resolved.
     clauses.push({start:c.start,end:c.end,evidence:c.evidence,role,state,modality:reference?"unknown":c.modality});last=c.end;
   }
   const covered=clauses.reduce((n,c)=>n+c.evidence.replace(/\s/g,"").length,0);
   const total=source.replace(/\s/g,"").length;
   const coverage=total?covered/total:0;
   // If ANY context marker appears in whole source, keep quantitative planning evidence separate.
   const hasContext=cue.test(plain(source))||isReference(plain(source))||clauses.some(c=>["conditional","alternative","negated","unknown"].includes(c.state)||c.role==="reference");
   const failedChunks=report.failedChunks??0;
   const requiresReview=report.status==="review_required"||failedChunks>0||coverage<.95||hasContext;
   return {schema,clauses,coverage,status:requiresReview?"review_required":"grounded_candidate",hasContext,failedChunks,sourceText:source};
 }
 async function interpret(source,adapter,signal){
   const fallback=reason=>({schema,clauses:[],coverage:0,status:"unavailable",reason,modelUsed:false,hasContext:cue.test(plain(String(source||"")))||isReference(plain(String(source||"")))});
   if(!safe(source)||!source.trim()||!adapter||typeof adapter.understandSession!=="function")return fallback("local_model_unavailable_or_input_restricted");
   const clauses=[];let failed=0;
   for(const range of split(source)){
     if(signal?.aborted)return fallback("cancelled");
     const chunk=source.slice(range.start,range.end);
     if(chunk.length>420){failed++;continue;}
     let result;try{result=await adapter.understandSession(chunk,signal);}catch{failed++;continue;}
     if(!result||!Array.isArray(result.clauses)||!result.clauses.length||result.clauses.length>16){failed++;continue;}
     let cursor=0;const local=[];let invalid=false;
     for(const c of result.clauses){
       if(!c||typeof c.evidence!=="string"||!c.evidence.trim()){invalid=true;break;}
       const index=chunk.indexOf(c.evidence,cursor);if(index<0){invalid=true;break;}
       local.push({start:range.start+index,end:range.start+index+c.evidence.length,evidence:c.evidence,role:c.role,state:c.state,modality:c.modality});cursor=index+c.evidence.length;
     }
     if(invalid||!validate(source,{schema,clauses:local})){failed++;continue;}
     clauses.push(...local);
   }
   if(!clauses.length)return fallback("no_grounded_language_output");
   const checked=validate(source,{schema,clauses,sourceText:source,failedChunks:failed});if(!checked)return fallback("invalid_language_output");
   return {...checked,status:failed?"review_required":checked.status,failedChunks:failed,modelUsed:true,model:String(adapter.name||"local-unknown").slice(0,80)};
 }
 return Object.freeze({schema,validate,interpret,split,hasContext:source=>cue.test(plain(String(source||"")))||isReference(plain(String(source||"")))});
})();
 function resolveReference(source,scope,snapshots){
 const norm=v=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
 const t=norm(source);
 const explicit=/^(?:idem|identique a|meme seance que|repeter|repeat|same as)\s+(?:la\s+)?(?:seance|session)\s*(?:n[o°]\s*)?(\d{1,3})[.!]?$/.exec(t);
 const dated=/^(?:idem|identique a|meme seance que|same as)\s+(?:le\s+)?(\d{4}-\d{2}-\d{2})[.!]?$/.exec(t);
 const reject=reason=>({status:"unresolved",reason,source:null});
 if(!explicit&&!dated)return linguistic.hasContext(source)?reject("not_an_exact_copy_instruction"):{status:"not_applicable",reason:"no_explicit_reference",source:null};
 if(!scope||typeof scope.athlete_id!=="string"||!scope.athlete_id||typeof scope.program_key!=="string"||!scope.program_key||!Number.isInteger(scope.sequence_number)||typeof scope.prediction_at!=="string"||!/(Z|[+-]\d\d:\d\d)$/.test(scope.prediction_at)||!Number.isFinite(Date.parse(scope.prediction_at)))return reject("scope_required");
 const cutoff=Date.parse(scope.prediction_at);
 const eligible=(Array.isArray(snapshots)?snapshots:[]).filter(x=>x&&x.athlete_id===scope.athlete_id&&x.program_key===scope.program_key&&x.authorized===true&&typeof x.snapshot_id==="string"&&x.snapshot_id&&Number.isInteger(x.sequence_number)&&x.sequence_number<scope.sequence_number&&typeof x.available_at==="string"&&/(Z|[+-]\d\d:\d\d)$/.test(x.available_at)&&Number.isFinite(Date.parse(x.available_at))&&Date.parse(x.available_at)<=cutoff&&typeof x.text==="string"&&x.text.trim()&&x.text.length<=4096&&(explicit?x.sequence_number===Number(explicit[1]):x.session_date===dated[1]));
 if(eligible.length!==1)return reject(eligible.length?"ambiguous_reference":"no_authorized_prior_snapshot");
 const x=eligible[0];
 if(linguistic.hasContext(x.text)||/\b(?:seance|session)\s+\d+\b/i.test(norm(x.text)))return reject("nested_or_contextual_reference");
 return {status:"resolved_candidate",reason:"exact_prior_prescription_copy",snapshot_id:x.snapshot_id,source:x.text};
}
 const ABR=(function buildABR(extract,sessionText) {
  "use strict";
  const version="athlys-abr-1";
  const clamp=(n,l,h)=>Math.min(h,Math.max(l,n));
  const num=(v,l,h)=>v===null||v===undefined||v===""||typeof v==="boolean"||!Number.isFinite(Number(v))||Number(v)<l||Number(v)>h?null:Number(v);
  const day=v=>{const s=String(v||"").slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;const t=Date.parse(s+"T00:00:00Z");return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?t:null;};
  const ts=v=>{if(typeof v!=="string"||!/(?:Z|[+-]\d\d:\d\d)$/.test(v))return null;let t=Date.parse(v);return Number.isFinite(t)?t:null;};
  const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const mean=x=>x.length?x.reduce((a,b)=>a+b,0)/x.length:null;
  const median=x=>{if(!x.length)return null;let s=x.slice().sort((a,b)=>a-b),i=Math.floor(s.length/2);return s.length%2?s[i]:(s[i-1]+s[i])/2;};
  const specs={reference_resolved:[0,1,1],linguistic_coverage:[0,1,.1],linguistic_required:[0,96,2],linguistic_conditional:[0,96,1],linguistic_negated:[0,96,1],linguistic_reference:[0,96,1],linguistic_goal:[0,96,1],jump_reps:[1,1000,10],throw_reps:[1,1000,10],timed_reps:[1,1000,5],planned_rpe:[1,10,1],planned_duration:[1,900,15],distance:[0,100000,500],reps:[1,100,5],recovery:[0,3600,30],between_recovery:[0,3600,60],warmup:[0,7200,120],cooldown:[0,7200,120],timed_work:[0,54000,120],strength_reps:[1,1000,10],intensity_vma:[30,150,10],intensity_fcmax:[30,100,10],intensity_1rm:[10,100,10],sleep:[0,24,1],rest_hr:[20,220,5],hrv:[1,300,10],wellbeing:[1,5,1],pain:[0,10,2],gap:[0,3650,2],history_count:[0,5000,10]};
  for(const w of [1,3,7,14,28,42,90]) {
    specs["count_"+w]=[0,500,2];specs["rpe_mean_"+w]=[1,10,1];specs["rpe_sd_"+w]=[0,5,1];specs["duration_mean_"+w]=[1,900,15];specs["load_"+w]=[0,1000000,250];
  }
  for(const t of [1,4,14,42])specs["decay_load_"+t]=[0,1000000,250];
  // Experimental temporal pattern features, no diagnosis or invented missing days.
  Object.assign(specs,{rpe_slope_14:[-9,9,.25],rpe_slope_42:[-9,9,.1],rpe_recent_shift:[-9,9,.5],rpe_change_mad:[0,9,.5],rpe_consecutive_delta:[-9,9,.5],rpe_run_up:[0,90,1],rpe_run_down:[0,90,1],load_recent_ratio:[0,20,.25],load_cv_28:[0,10,.25],duration_rpe_corr:[-1,1,.2],motif_up_3:[0,1,.1],motif_down_3:[0,1,.1],motif_peak_3:[0,1,.1],motif_trough_3:[0,1,.1],motif_coverage_28:[0,1,.1]});
  function temporalPatterns(history){
    const grouped=new Map();
    for(const h of history){if(h.age>90)continue;const a=grouped.get(h.age)||[];a.push(h);grouped.set(h.age,a);}
    const days=[...grouped.entries()].sort((a,b)=>b[0]-a[0]).map(([age,items])=>({age,r:mean(items.map(h=>h.r)),load:items.reduce((s,h)=>s+h.load,0)}));
    const recent=days.filter(d=>d.age<=28),out={};
    function slope(n){const v=days.filter(d=>d.age<=n);if(v.length<4)return null;const x=v.map(d=>-d.age),y=v.map(d=>d.r),mx=mean(x),my=mean(y),den=x.reduce((s,a)=>s+(a-mx)**2,0);return den?x.reduce((s,a,i)=>s+(a-mx)*(y[i]-my),0)/den:null;}
    out.rpe_slope_14=slope(14);out.rpe_slope_42=slope(42);
    const near=days.filter(d=>d.age<=7),far=days.filter(d=>d.age>7&&d.age<=28);
    out.rpe_recent_shift=near.length>=3&&far.length>=3?mean(near.map(d=>d.r))-mean(far.map(d=>d.r)):null;
    const deltas=[],triples=[];for(let i=1;i<recent.length;i++){
      if(recent[i-1].age-recent[i].age!==1)continue;
      deltas.push(recent[i].r-recent[i-1].r);
      if(i>=2&&recent[i-2].age-recent[i-1].age===1)triples.push([recent[i-1].r-recent[i-2].r,recent[i].r-recent[i-1].r]);
    }
    const md=median(deltas);out.rpe_change_mad=deltas.length>=3?median(deltas.map(d=>Math.abs(d-md))):null;
    out.rpe_consecutive_delta=deltas.length?mean(deltas):null;
    let up=0,down=0;for(let i=recent.length-1;i>0;i--){if(recent[i-1].age-recent[i].age!==1||recent[i].r<=recent[i-1].r)break;up++;}
    for(let i=recent.length-1;i>0;i--){if(recent[i-1].age-recent[i].age!==1||recent[i].r>=recent[i-1].r)break;down++;}
    out.rpe_run_up=deltas.length?up:null;out.rpe_run_down=deltas.length?down:null;
    const oldload=mean(far.map(d=>d.load));out.load_recent_ratio=near.length>=3&&far.length>=3&&oldload>0?mean(near.map(d=>d.load))/oldload:null;
    const m=mean(recent.map(d=>d.load));out.load_cv_28=recent.length>=4&&m>0?Math.sqrt(mean(recent.map(d=>(d.load-m)**2)))/m:null;
    const paired=history.filter(h=>h.age<=28);let corr=null;if(paired.length>=5){const x=mean(paired.map(h=>h.duration)),y=mean(paired.map(h=>h.r)),xx=paired.reduce((s,h)=>s+(h.duration-x)**2,0),yy=paired.reduce((s,h)=>s+(h.r-y)**2,0);if(xx>0&&yy>0)corr=paired.reduce((s,h)=>s+(h.duration-x)*(h.r-y),0)/Math.sqrt(xx*yy);}
    out.duration_rpe_corr=corr;
    for(const [name,predicate] of Object.entries({up:([a,b])=>a>0&&b>0,down:([a,b])=>a<0&&b<0,peak:([a,b])=>a>0&&b<0,trough:([a,b])=>a<0&&b>0}))out["motif_"+name+"_3"]=triples.length>=2?triples.filter(predicate).length/triples.length:null;
    out.motif_coverage_28=recent.length?recent.length/28:null;
    return out;
  }
  function recursiveDistance(raw) {
  // Recognize only balanced, explicit distance repetition expressions.
  // Do not claim full understanding of unrelated or mixed text.
  const s=String(raw||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/×/g,"x");
  if(/\b\d+\s*[-–]\s*\d+\s*x\b|\b(?:ou|or)\b/.test(s))return {status:"ambiguous",blocks:[],distance:null,reps:null};
  let blocks=[],bad=false;
  function parseAt(start,depth){
    if(depth>6)return null;
    const lead=/^(\d{1,3})\s*x\s*/.exec(s.slice(start));if(!lead)return null;
    const n=Number(lead[1]);if(n<1||n>100)return null;
    let i=start+lead[0].length;
    if(s[i]==="("){
      let end=i+1,level=1;
      for(;end<s.length&&level;end++){if(s[end]==="(")level++;else if(s[end]===")")level--;}
      if(level)return null;
      const children=[];let p=i+1;
      while(p<end-1){
        const match=/\b\d{1,3}\s*x\s*/.exec(s.slice(p,end-1));if(!match)break;
        const child=parseAt(p+match.index,depth+1);if(!child||child.end>end-1)return null;
        children.push(child);p=child.end;
      }
      if(!children.length)return null;
      const distance=n*children.reduce((t,b)=>t+b.distance,0),reps=n*children.reduce((t,b)=>t+b.reps,0);
      return {kind:"group",repeat:n,children,start,end,distance,reps};
    }
    const leaf=/^(\d+(?:[.,]\d+)?)\s*(km|m)\b/.exec(s.slice(i));
    if(!leaf)return null;
    const metres=Number(leaf[1].replace(",","."))*(leaf[2]==="km"?1000:1);
    if(!Number.isFinite(metres)||metres<10||metres>50000)return null;
    return {kind:"distance",repeat:n,metres,start,end:i+leaf[0].length,distance:n*metres,reps:n};
  }
  let pos=0;
  while(pos<s.length){
    const m=/\b\d{1,3}\s*x\s*(?:\(|\d+(?:[.,]\d+)?\s*(?:km|m)\b)/.exec(s.slice(pos));if(!m)break;
    const start=pos+m.index,b=parseAt(start,0);
    if(!b){bad=true;break;}blocks.push(b);pos=b.end;
  }
  const distance=blocks.reduce((t,b)=>t+b.distance,0),reps=blocks.reduce((t,b)=>t+b.reps,0);
  if(bad||distance>100000||reps>100||/\b\d+\s*x\s*\([^)]*$/.test(s))return {status:"ambiguous",blocks:[],distance:null,reps:null};
  return {status:blocks.length?"partial_structured":"insufficient",blocks,distance:blocks.length?distance:null,reps:blocks.length?reps:null};
}
  function mixedGrammar(raw){
 const t=String(raw||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/×/g,"x").replace(/(\d+)\s*[’′']/g,"$1 min ").replace(/(\d+)\s*[”″"]/g,"$1 s ");
 const empty=()=>({distance:0,distance_reps:0,timed_work:0,timed_reps:0,strength_reps:0,jump_reps:0,throw_reps:0});
 const sum=(a,b,n=1)=>{for(const k of Object.keys(a))a[k]+=n*b[k];return a;};
 if(/\b(?:ou|or)\b|\b\d+\s*[-–]\s*\d+\s*x\b/.test(t))return {status:"ambiguous",blocks:[],totals:null};
 function at(start,depth){
   if(depth>6)return null;
   const m=/^(\d{1,3})\s*(?:x|fois)\s*/.exec(t.slice(start));if(!m)return null;
   const n=Number(m[1]),i=start+m[0].length;if(n<1||n>100)return null;
   if(t[i]==="("){
     let end=i+1,l=1;for(;end<t.length&&l;end++){if(t[end]==="(")l++;else if(t[end]===")")l--;}if(l)return null;
     const children=[],totals=empty();let p=i+1;
     while(p<end-1){const hit=/\b\d{1,3}\s*(?:x|fois)\s*/.exec(t.slice(p,end-1));if(!hit)break;const child=at(p+hit.index,depth+1);if(!child||child.end>end-1)return null;children.push(child);sum(totals,child.totals,n);p=child.end;}
     if(!children.length)return null;
     // Unknown residual work within parentheses is not silently counted as zero.
     return {kind:"group",repeat:n,children,totals,start,end};
   }
   const leaf=/^(\d+(?:[.,]\d+)?)\s*(km|m|min(?:utes?)?|s(?:ec(?:ondes?)?)?|reps?|repetitions?|sauts?|jumps?|lancers?|throws?)\b/.exec(t.slice(i));if(!leaf)return null;
   const v=Number(leaf[1].replace(",",".")),u=leaf[2],totals=empty();let kind;
   if(u==="km"||u==="m"){const d=v*(u==="km"?1000:1);if(d<10||d>50000)return null;totals.distance=n*d;totals.distance_reps=n;kind="distance";}
   else if(u.startsWith("min")||u==="s"||u.startsWith("sec")){const d=v*(u.startsWith("min")?60:1);if(d<=0||d>7200)return null;totals.timed_work=n*d;totals.timed_reps=n;kind="time";}
   else {if(!Number.isInteger(v)||v<1||v>100)return null;const k=/^(saut|jump)/.test(u)?"jump_reps":/^(lancer|throw)/.test(u)?"throw_reps":"strength_reps";totals[k]=n*v;kind=k;}
   return {kind,repeat:n,quantity:v,unit:u,totals,start,end:i+leaf[0].length};
 }
 let pos=0,blocks=[],totals=empty(),unrecognized=0;
 while(pos<t.length){const h=/\b\d{1,3}\s*(?:x|fois)\s*/.exec(t.slice(pos));if(!h)break;const i=pos+h.index,b=at(i,0);if(!b){unrecognized++;pos=i+h[0].length;continue;}blocks.push(b);sum(totals,b.totals);pos=b.end;}
 if(unrecognized||totals.distance>100000||totals.distance_reps>100||totals.timed_work>54000||Object.values(totals).some(v=>!Number.isFinite(v))||totals.strength_reps>1000||totals.jump_reps>1000||totals.throw_reps>1000)return {status:"ambiguous",blocks:[],totals:null};
 return {status:blocks.length?"partial_structured":"insufficient",blocks,totals:blocks.length?totals:null};
}
  function semantic(text) {
    const raw=String(text||"").slice(0,4096);
    const normalized=raw.replace(/(\d+)\s*[’′']/g,"$1 min ").replace(/(\d+)\s*[”″"]/g,"$1 s ");
    const s=norm(normalized), parsed=extract(normalized);
    const recursive=recursiveDistance(normalized);
    const recursiveOK=recursive.status==="partial_structured";
    const mixed=mixedGrammar(normalized),mixedOK=mixed.status==="partial_structured",mt=mixed.totals||{};
    const ambiguous=mixed.status==="ambiguous"||(!mixedOK&&((!recursiveOK&&parsed.ast.status==="ambiguous")||recursive.status==="ambiguous"))||/\b\d+\s*[-–]\s*\d+\s*(?:x|×|fois)\b/.test(s)||/\b(?:ou|or)\b/.test(s);
    const phase=(word)=>{let v=s.match(new RegExp("(\\d+(?:[.,]\\d+)?)\\s*(min|s)\\s*(?:de\\s*)?(?:"+word+")\\b"))||s.match(new RegExp("(?:"+word+")\\s*[:=]?\\s*(\\d+(?:[.,]\\d+)?)\\s*(min|s)\\b"));return v?num(Number(v[1].replace(",","."))*(v[2]==="min"?60:1),0,7200):null;};
    const warmup=phase("echauffement|warm[ -]?up");
    const cooldown=phase("retour au calme|cool[ -]?down");
    function reference(ref){let vals=[...s.matchAll(new RegExp("(\\d+(?:[.,]\\d+)?)\\s*%\\s*(?:de\\s*(?:la\\s*)?)?(?:"+ref+")\\b","g"))].map(x=>Number(x[1].replace(",",".")));return vals.length&&vals.every(v=>v===vals[0])?vals[0]:null;}
    let timed=0,timedN=0;
    // Avoid partial extraction from nested or alternative timed blocks.
    if(!ambiguous&&!/\d+\s*(?:x|×)\s*\(/.test(s))for(const m of s.matchAll(/\b(\d+)\s*(?:x|×|fois)\s*(\d+(?:[.,]\d+)?)\s*(min|s)\b/g)){timed+=Number(m[1])*Number(m[2].replace(",","."))*(m[3]==="min"?60:1);timedN++;}
    let strength=0,strengthN=0;
    if(!ambiguous&&!/\d+\s*(?:x|×)\s*\(/.test(s))for(const m of s.matchAll(/\b(\d+)\s*(?:x|×)\s*(\d+)\s*(?:reps?|repetitions?)\b/g)){strength+=Number(m[1])*Number(m[2]);strengthN++;}
    const kinds=[];for(const [name,re] of Object.entries({speed:/\bsprint|accelerations?/,interval:/\bfractionne|intervalles?|vma|fartlek/,endurance:/\bfooting|endurance|seuil|tempo|trail|marche/,strength:/\bmusculation|squat|force|lancer|javelot|disque/,power:/\bsaut|perche|plyometr|haies/,recovery:/\bmobilite|stretching|etirements|repos\b/}))if(re.test(s))kinds.push(name);
    if(parsed.modality!=="unknown"&&!kinds.includes(parsed.modality))kinds.push(parsed.modality);
    return {mixed_session_ast:mixed,recursive_distance_ast:recursive, distance_blocks:ambiguous?[]:parsed.ast.blocks.map(b=>({rounds:b.rounds,repetitions:b.repetitions,distancePerRepM:b.distancePerRepM,totalDistanceM:b.totalDistanceM,intraRecoverySeconds:b.intraRecoverySeconds})),status:ambiguous?"ambiguous":parsed.featureCount||recursiveOK||mixedOK||timedN||strengthN||warmup!==null||cooldown!==null?"partial_structured":"insufficient",modalities:kinds,planned_rpe:parsed.explicitlyPlannedRpe, distance:ambiguous?null:mixedOK?mt.distance||null:recursiveOK?recursive.distance:parsed.workDistanceM,reps:ambiguous?null:mixedOK?mt.distance_reps||null:recursiveOK?recursive.reps:parsed.repetitions,recovery:ambiguous?null:parsed.recoverySeconds,between_recovery:ambiguous?null:parsed.betweenBlocksRecoverySeconds,warmup,cooldown,timed_work:ambiguous?null:mixedOK?mt.timed_work||null:timedN?timed:null,strength_reps:ambiguous?null:mixedOK?mt.strength_reps||null:strengthN?strength:null,jump_reps:ambiguous?null:mt.jump_reps||null,throw_reps:ambiguous?null:mt.throw_reps||null,timed_reps:ambiguous?null:mt.timed_reps||null,intensity_vma:ambiguous?null:reference("vma|mas"),intensity_fcmax:ambiguous?null:reference("fcmax|fc max|hrmax"),intensity_1rm:ambiguous?null:reference("1rm|1 rm")};
  }
  function prepare(input){
    if(!input||typeof input.athleteId!=="string"||!input.athleteId)throw Error("athlete_scope_required");
    const cutoff=ts(input.predictionAt),planDay=day(input.asOf);
    if(cutoff===null||planDay===null)throw Error("explicit_prediction_timestamp_and_plan_date_required");
    const limit=Math.min(planDay,day(new Date(cutoff).toISOString()));
    const source=sessionText(input.session)||input.sessionText||input.text||"";
    const reference=resolveReference(source,{athlete_id:input.athleteId,program_key:input.referenceContext?.program_key,sequence_number:input.referenceContext?.sequence_number,prediction_at:input.predictionAt},input.referenceContext?.snapshots);
    const resolved=reference.status==="resolved_candidate";
    const sem=semantic(resolved?reference.source:source);
    const rawLanguage=input.linguisticReport||input.linguistic_report||input.session?.linguisticReport||input.session?.linguistic_report||input.session?.content?.linguistic_report;
    // Legacy reports without source binding require reanalysis; malformed/stale reports cannot silently promote quantities.
    const language=rawLanguage&&rawLanguage.sourceText===source?linguistic.validate(source,rawLanguage):null;
    const uncertain=!resolved&&(linguistic.hasContext(source)||Boolean(rawLanguage&&(!language||language.status!=="grounded_candidate")));
    if(uncertain){for(const k of ["distance","reps","timed_work","timed_reps","strength_reps","jump_reps","throw_reps","recovery","between_recovery","intensity_vma","intensity_fcmax","intensity_1rm","planned_rpe","warmup","cooldown"])sem[k]=null;}
    let features={};for(const k of Object.keys(specs))features[k]=null;
    for(const k of Object.keys(sem))if(specs[k])features[k]=num(sem[k],...specs[k].slice(0,2));
    if(resolved)features.reference_resolved=1;
    if(language){features.linguistic_coverage=language.coverage;features.linguistic_required=language.clauses.filter(c=>c.state==="required").length;features.linguistic_conditional=language.clauses.filter(c=>c.state==="conditional"||c.state==="alternative").length;features.linguistic_negated=language.clauses.filter(c=>c.state==="negated").length;features.linguistic_reference=language.clauses.filter(c=>c.role==="reference").length;features.linguistic_goal=language.clauses.filter(c=>c.role==="goal").length;}
    const explicit=num(input.plannedRpe,1,10);
    const targetConflict=explicit!==null&&features.planned_rpe!==null&&Math.abs(explicit-features.planned_rpe)>0.01;
    features.planned_rpe=targetConflict?null:explicit??features.planned_rpe;
    features.planned_duration=num(input.durationMinutes,1,900);
    const hist=[],seen=new Set();
    for(const h of Array.isArray(input.history)?input.history:[]){
      if(!h||h.athlete_id!==input.athleteId||h.completed!==true)continue;
      if(input.research===true&&h.training_use_authorized!==true)continue;
      const d=day(h.session_date),available=ts(h.available_at||h.created_at),r=num(h.rpe,1,10),duration=num(h.duration_minutes,1,900);
      if(d===null||d>=limit||available===null||available>cutoff||available<d||r===null||duration===null||typeof h.id!=="string"||seen.has(h.id))continue;
      seen.add(h.id);hist.push({age:(limit-d)/86400000,r,duration,load:r*duration});
    }
    features.history_count=hist.length;
    features.gap=hist.length?Math.min(...hist.map(h=>h.age)):null;
    for(const w of [1,3,7,14,28,42,90]){
      const a=hist.filter(h=>h.age<=w),m=mean(a.map(h=>h.r));
      // An empty window is not proof that no training occurred.
      features["count_"+w]=a.length||null;features["rpe_mean_"+w]=m;
      features["rpe_sd_"+w]=a.length>=2?Math.sqrt(mean(a.map(h=>(h.r-m)**2))):null;
      features["duration_mean_"+w]=mean(a.map(h=>h.duration));
      features["load_"+w]=a.length?a.reduce((s,h)=>s+h.load,0):null;
    }
    for(const t of [1,4,14,42])features["decay_load_"+t]=hist.length?hist.reduce((s,h)=>s+h.load*Math.exp(-h.age/t),0):null;
    Object.assign(features,temporalPatterns(hist));
    for(const k of ["sleep","rest_hr","hrv","wellbeing","pain"]){
      const item=input.optional&&input.optional[k],time=item&&ts(item.available_at),measured=item&&ts(item.measured_at);
      if(item&&item.athlete_id===input.athleteId&&time!==null&&measured!==null&&measured<=time&&time<=cutoff&&cutoff-measured<=48*3600000&&(input.research!==true||item.training_use_authorized===true))features[k]=num(item.value,...specs[k].slice(0,2));
    }
    for(const k of Object.keys(specs))features[k]=num(features[k],...specs[k].slice(0,2));
    return {schema:version,horizon:"pre",sport:norm(input.sport).trim(),features,modalities:sem.modalities,semantic_status:targetConflict?"conflicting_target":uncertain?"linguistic_review_required":sem.status,linguistic_status:language?.status||"unavailable",reference_status:reference.status,availability:Object.fromEntries(Object.keys(features).map(k=>[k,features[k]!==null])),history_n:hist.length,prediction_at:new Date(cutoff).toISOString()};
  }
  const bin=(k,v)=>String(Math.floor(v/specs[k][2]));
  function assertRow(row){
    if(!row||row.authorized!==true||typeof row.athlete_id!=="string"||!row.athlete_id||!row.prepared||row.prepared.schema!==version||row.prepared.horizon!=="pre"||num(row.rpe,1,10)===null||day(row.session_date)===null||ts(row.prepared.prediction_at)===null||ts(row.label_available_at)===null||ts(row.label_available_at)<=ts(row.prepared.prediction_at)||day(row.session_date)<day(row.prepared.prediction_at))throw Error("invalid_training_row");
    for(const k of Object.keys(row.prepared.features))if(!specs[k])throw Error("unknown_feature");
  }
  function split(rows,cutoff,heldAthletes,heldClubs=[]){
    const d=day(cutoff);if(d===null||!heldAthletes.length&&!heldClubs.length)throw Error("split_required");
    rows.forEach(assertRow);
    const held=r=>heldAthletes.includes(r.athlete_id)||heldClubs.includes(r.club_id);
    if(heldClubs.length&&rows.some(r=>!r.club_id))throw Error("missing_club_identity");
    const train=rows.filter(r=>!held(r)&&day(r.session_date)<d&&ts(r.label_available_at)<d);
    const evaluation=rows.filter(r=>held(r)&&day(r.session_date)>=d&&ts(r.prepared.prediction_at)>=d);
    const ids=new Set(train.map(r=>r.athlete_id));
    if(evaluation.some(r=>ids.has(r.athlete_id)))throw Error("athlete_overlap");
    if(heldClubs.length&&evaluation.some(r=>train.some(t=>t.club_id===r.club_id)))throw Error("club_overlap");
    if(!train.length||!evaluation.length)throw Error("empty_split");
    return {train,evaluation,club_holdout:heldClubs.length>0,excluded:rows.length-train.length-evaluation.length};
  }
  function fit(rows){
    if(rows.length<100||new Set(rows.map(r=>r.athlete_id)).size<12)throw Error("insufficient_population_data");
    rows.forEach(assertRow);
    const sports=Object.create(null);
    for(const row of rows){
      const p=row.prepared,s=p.sport;if(!s)throw Error("sport_required");
      const g=sports[s]||(sports[s]={counts:Array(10).fill(0),tables:{},n:0});
      let k=clamp(Math.round(row.rpe),1,10)-1;g.counts[k]++;g.n++;
      for(const f of Object.keys(specs)){
        const v=num(p.features[f],...specs[f].slice(0,2));if(v===null)continue;
        const table=g.tables[f]||(g.tables[f]={total:Array(10).fill(0),bins:{}}),b=bin(f,v);
        (table.bins[b]||(table.bins[b]=Array(10).fill(0)))[k]++;table.total[k]++;
      }
      for(const m of p.modalities||[])if(["speed","interval","endurance","strength","power","recovery"].includes(m)){
        const table=g.tables["mod_"+m]||(g.tables["mod_"+m]={total:Array(10).fill(0),bins:{yes:Array(10).fill(0)}});table.total[k]++;table.bins.yes[k]++;
      }
    }
    return {schema:version,stage:"research_only",horizon:"pre",sports,training_n:rows.length};
  }
  function choose(p){return Array.from({length:10},(_,i)=>({r:i+1,hit:p.reduce((s,v,k)=>s+(Math.abs(k-i)<=2?v:0),0),mae:p.reduce((s,v,k)=>s+v*Math.abs(k-i),0)})).sort((a,b)=>b.hit-a.hit||a.mae-b.mae||a.r-b.r)[0];}
  function predict(prepared,artifact,personal=[]){
    if(!artifact||artifact.schema!==version||artifact.stage!=="research_only"||!prepared||prepared.schema!==version||prepared.horizon!=="pre")return {status:"abstain",reason:"no_compatible_research_artifact"};
    const g=artifact.sports&&Object.prototype.hasOwnProperty.call(artifact.sports,prepared.sport)?artifact.sports[prepared.sport]:null;if(!g||g.n<50)return {status:"abstain",reason:"sport_not_supported"};
    const log=g.counts.map(n=>Math.log((n+1)/(g.n+10))), contributions=[];
    // Temper likelihoods to reduce overconfidence from correlated windows; calibrate later.
    for(const [f,table] of Object.entries(g.tables)){
      let b=null;if(specs[f]){const v=num(prepared.features[f],...specs[f].slice(0,2));if(v!==null)b=bin(f,v);}else if(f.startsWith("mod_")&&prepared.modalities.includes(f.slice(4)))b="yes";
      if(b===null||!table.bins[b])continue;
      const counts=table.bins[b],total=counts.reduce((s,v)=>s+v,0);if(total<5)continue;
      const likelihood=counts.map((v,k)=>Math.log((v+2)/(table.total[k]+2*Math.max(2,Object.keys(table.bins).length))));
      contributions.push(likelihood);
    }
    const scale=Math.min(1,3/Math.max(1,contributions.length));
    for(const l of contributions)for(let k=0;k<10;k++)log[k]+=scale*l[k];
    const mx=Math.max(...log),weights=log.map(v=>Math.exp(v-mx)),z=weights.reduce((s,v)=>s+v,0),p=weights.map(v=>v/z);
    const collective=choose(p);
    // Personal adaptation uses only frozen, pre-session predictions and prior labels.
    // Caller must scope history to the same authenticated athlete; no arbitrary history accepted.
    return {status:"research_only",collective,probabilities:p,used_features:contributions.length,personal:null,calibrated:false};
  }
  function personalize(query,group,past){
    if(!query||typeof query.athlete_id!=="string"||!group||group.status!=="research_only")return {status:"abstain"};
    const t=ts(query.prediction_at);if(t===null)return {status:"abstain"};
    const rows=(past||[]).filter(h=>h.athlete_id===query.athlete_id&&h.authorized===true&&ts(h.label_available_at)!==null&&ts(h.label_available_at)<t&&ts(h.prediction_at)!==null&&ts(h.prediction_at)<ts(h.label_available_at)&&day(h.session_date)!==null&&day(h.session_date)<day(query.prediction_at)&&num(h.actual,1,10)!==null&&num(h.group_rpe,1,10)!==null);
    if(rows.length<20)return {status:"group_only",rpe:group.collective.r,reason:"insufficient_prior"};
    const sorted=rows.slice().sort((a,b)=>ts(a.label_available_at)-ts(b.label_available_at)),seen=new Set(),eligible=sorted.filter(h=>typeof h.session_id==="string"&&!seen.has(h.session_id)&&(seen.add(h.session_id),true));
    const shift=(history,at,cutDay)=>{let sw=0,sr=0;for(const h of history){if(ts(h.label_available_at)>=at||day(h.session_date)>=cutDay)continue;const w=Math.exp(-(at-ts(h.label_available_at))/(90*86400000));sw+=w;sr+=w*clamp(h.actual-h.group_rpe,-4,4);}return {b:sr/(12+sw),w:sw};};
    let n=0,base=0,candidate=0,bh=0,ch=0;
    for(const h of eligible.slice(15)){const s=shift(eligible,ts(h.prediction_at),day(h.session_date));if(s.w<6)continue;const x=clamp(Math.round(h.group_rpe+s.b),1,10),a=Math.abs(h.actual-h.group_rpe),b=Math.abs(h.actual-x);n++;base+=a;candidate+=b;bh+=a<=2;ch+=b<=2;}
    const s=shift(eligible,t,day(query.prediction_at));
    if(n<12||base-candidate<.05*n||ch<bh||s.w<6)return {status:"group_only",rpe:group.collective.r,reason:"no_prequential_gain",n};
    return {status:"personal_research_only",rpe:clamp(Math.round(group.collective.r+s.b),1,10),bias:s.b,n,calibrated:false};
  }
  const adaptive=(function adaptiveExtensions(){
  const optionalKeys=["sleep","rest_hr","hrv","wellbeing","pain"];
  const coreMask=p=>({...p,features:Object.fromEntries(Object.entries(p.features).map(([k,v])=>[k,optionalKeys.includes(k)?null:v])),availability:Object.fromEntries(Object.entries(p.availability||{}).map(([k,v])=>[k,optionalKeys.includes(k)?false:v]))});
  const available=p=>optionalKeys.filter(k=>num(p.features[k],...specs[k].slice(0,2))!==null).length;
  const metric=(rows,fn)=>{
    let hits=0,sum=0,n=0,abstentions=0,extreme=0;
    for(const r of rows){const p=fn(r);if(!Number.isFinite(p)){abstentions++;continue;}const e=Math.abs(r.rpe-p);hits+=e<=2?1:0;sum+=e;extreme+=e>=4?1:0;n++;}
    return {eligible:rows.length,predicted:n,abstentions,hits,pm2_all:rows.length?hits/rows.length:null,mae:n?sum/n:null,extreme_rate:n?extreme/n:null};
  };
  const predictCore=(p,a)=>predict(coreMask(p),a);
  function mixed(p,a,w){
    const g=predictCore(p,a.core),r=predict(p,a.rich);
    if(g.status!=="research_only")return g;
    if(!available(p)||r.status!=="research_only"||w===0)return {...g,expert:"core"};
    const prob=g.probabilities.map((v,k)=>(1-w)*v+w*r.probabilities[k]);
    return {...g,collective:choose(prob),probabilities:prob,expert:"mixed",calibrated:false};
  }
  function assertIndependent(train,val){
    train.forEach(assertRow);val.forEach(assertRow);
    if(!train.length||!val.length)throw Error("empty_training_or_tuning");
    const max=Math.max(...train.map(r=>ts(r.label_available_at))),min=Math.min(...val.map(r=>ts(r.prepared.prediction_at)));
    if(max>=min)throw Error("temporal_overlap");
    const ids=new Set(train.map(r=>r.athlete_id));
    if(val.some(r=>ids.has(r.athlete_id)))throw Error("athlete_overlap");
    const all=[...train,...val],hasClubs=all.every(r=>typeof r.club_id==="string"&&r.club_id);
    if(hasClubs){const c=new Set(train.map(r=>r.club_id));if(val.some(r=>c.has(r.club_id)))throw Error("club_overlap");}
    return {club_holdout:hasClubs,train_n:train.length,tune_n:val.length};
  }
  // Learned core/rich mixture, with optional modality masks evaluated explicitly.
  // Fit only on training rows. Choose a nonzero rich weight only when it improves
  // tuning PM2 without worsening MAE. No claim about independent test performance.
  function fitAdaptive(train,tune){
    const partition=assertIndependent(train,tune),core=fit(train.map(r=>({...r,prepared:coreMask(r.prepared)}))),rich=fit(train);
    const model={schema:"athlys-abr-adaptive-v1",stage:"research_only",core,rich,weight:0,partition};
    const richTune=tune.filter(r=>available(r.prepared)>0);
    const baseline=metric(richTune,r=>mixed(r.prepared,model,0).collective?.r);
    let best=baseline;
    if(richTune.length>=100&&new Set(richTune.map(r=>r.athlete_id)).size>=5)for(const w of [.25,.5,.75,1]){
      const m=metric(richTune,r=>mixed(r.prepared,model,w).collective?.r);
      if(m.pm2_all>best.pm2_all&&m.mae<=baseline.mae){best=m;model.weight=w;}
    }
    model.tuning={natural_missing:metric(tune.filter(r=>!available(r.prepared)),r=>mixed(r.prepared,model,0).collective?.r),masked_all:metric(tune,r=>mixed(coreMask(r.prepared),model,0).collective?.r),rich_baseline:baseline,rich_selected:best};
    return model;
  }
  function predictAdaptive(p,a){if(!a||a.schema!=="athlys-abr-adaptive-v1"||a.stage!=="research_only")return {status:"abstain",reason:"missing_adaptive_artifact"};return mixed(p,a,a.weight);}
  return {fitAdaptive,predictAdaptive,coreMask,metric};
})();
 return Object.freeze({version,semantic,prepare,split,fit,predict,personalize,featureKeys:Object.freeze(Object.keys(specs)),...adaptive});
})(extract,sessionText);
 const enhanceLegacy=enhance;
 function enhanceWithABR(input,base){
   const result=enhanceLegacy(input,base);
   try{
     const enriched=ABR.prepare(Object.assign({},input,{research:input.research===true||input.abrResearchMode===true,asOf:input.asOf||input.session?.planned_date||new Date().toISOString().slice(0,10),predictionAt:input.predictionAt||new Date().toISOString()}));
     const metadata={abrSemanticStatus:enriched.semantic_status,flmLinguisticStatus:enriched.linguistic_status,flmReferenceStatus:enriched.reference_status,abrModalities:enriched.modalities,abrAvailableFeatureCount:Object.values(enriched.availability).filter(Boolean).length,abrHistoryCount:enriched.history_n,abrStage:"research_features_only"};
     // Do not replace the operational prediction with an unvalidated research model.
     if(input.abrResearchMode===true&&input.abrResearchArtifact&&input.predictionAt){
       const group=input.abrResearchArtifact.schema==="athlys-abr-adaptive-v1"?ABR.predictAdaptive(enriched,input.abrResearchArtifact):ABR.predict(enriched,input.abrResearchArtifact);
       const individual=ABR.personalize({athlete_id:input.athleteId,prediction_at:enriched.prediction_at},group,input.abrPriorPredictions||[]);
       metadata.abrResearch={group,individual,stage:"research_only",notValidated95:true};
     }
     return Object.freeze(Object.assign({},result,metadata));
   }catch(e){return result;}
 }
 return Object.freeze({version:VERSION,extract,parseSessionAst,sessionText,historySamples,enhance:enhanceWithABR,enrichWithLocalLM,linguistic,resolveReference,ABR});
});
