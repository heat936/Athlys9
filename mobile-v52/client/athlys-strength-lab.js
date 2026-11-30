/* Athlys Strength Lab — deterministic, offline-capable prescription editor.
   Exercise plans are stored in program_sessions.content.strength_blocks.
   A %1RM prescription is never silently converted to kg without an explicit,
   dated individual reference. The coach remains responsible for validation. */
(function(root,factory){
 "use strict";
 var api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 if(root)root.AthlysStrengthLab=api;
})(typeof window!=="undefined"?window:globalThis,function(){
 "use strict";
 var MAX=24;
 function esc(v){return String(v==null?"":v).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
 function finite(v){var n=Number(v);return v==null||v===""||!Number.isFinite(n)?null:n}
 function round(v,step){if(!Number.isFinite(v)||!Number.isFinite(step)||step<=0)return null;return Math.round((v+Number.EPSILON)/step)*step}
 function percentLoad(reference,pct,step){
  var one=finite(reference),p=finite(pct),s=finite(step);
  if(one===null||one<=0||p===null||p<=0||p>100||s===null||s<=0)return null;
  return Math.round(round(one*p/100,s)*1000)/1000;
 }
 function parsePositive(n,field,min,max){
  var v=finite(n);if(v===null||!Number.isFinite(v)||v<min||v>max)throw new Error(field+" : valeur attendue entre "+min+" et "+max+".");
  return v;
 }
 function recentReference(records,athleteId,exerciseTitle){
  if(!athleteId||!exerciseTitle)return null;
  var key=String(exerciseTitle).trim().toLocaleLowerCase("fr");
  var today=new Date().toISOString().slice(0,10);
  var rows=(records||[]).filter(function(x){
   return x.athlete_id===athleteId&&String(x.metric||"").trim().toLocaleLowerCase("fr")==="1rm · "+key&&
    String(x.unit||"").toLowerCase()==="kg"&&finite(x.result_value)>0&&/^\d{4}-\d{2}-\d{2}$/.test(String(x.achieved_on||""))&&String(x.achieved_on)<=today
  }).sort(function(a,b){return String(b.achieved_on||"").localeCompare(String(a.achieved_on||""))});
  return rows[0]?{kg:Number(rows[0].result_value),date:rows[0].achieved_on}:null;
 }
 function opts(arr,placeholder){
  return '<option value="">'+esc(placeholder)+'</option>'+(arr||[]).map(function(o){return '<option value="'+esc(o.value)+'">'+esc(o.label)+'</option>'}).join("");
 }
 function row(index,exercises,roster){
  var list=(exercises||[]).filter(function(x){return x&&x.id&&x.title}).map(function(x){return {value:x.id,label:x.title}});
  var people=(roster||[]).filter(function(x){return x&&x.id}).map(function(x){return {value:x.id,label:x.full_name||"Athlète"}});
  return '<fieldset data-strength-row class="athlys-strength-row"><legend>Exercice '+(index+1)+'</legend>'+
    '<div class="form-grid"><label>Exercice<select name="strength_exercise">'+opts(list,"Choisir un exercice")+'</select></label>'+
    '<label>Destinataire<select name="strength_athlete">'+opts(people,"Groupe / programme")+'</select></label>'+
    '<label>Séries<input name="strength_sets" type="number" min="1" max="20" step="1" value="3" required></label>'+
    '<label>Répétitions<input name="strength_reps" type="number" min="1" max="100" step="1" value="6" required></label>'+
    '<label>Mode de charge<select name="strength_mode"><option value="kg">Charge fixe (kg)</option><option value="percent_1rm">%1RM individuel</option></select></label>'+
    '<label>Charge fixe (kg)<input name="strength_kg" type="number" min="0" max="1500" step=".5"></label>'+
    '<label>%1RM<input name="strength_pct" type="number" min="1" max="100" step=".5"></label>'+
    '<label>1RM manuel (kg, facultatif)<input name="strength_reference" type="number" min=".5" max="1500" step=".5"></label>'+
    '<label>Date du 1RM manuel<input name="strength_reference_date" type="date"></label>'+
    '<label>Repos (s)<input name="strength_rest" type="number" min="0" max="3600" step="1" value="120"></label>'+
    '<label>Tempo<input name="strength_tempo" type="text" maxlength="30" placeholder="3-0-1-0"></label></div>'+
    '<p data-strength-preview class="muted">Choisissez une charge en kg ou un %1RM avec référence individuelle.</p>'+
    '<button type="button" class="btn" data-action="strength-row-remove">Retirer cet exercice</button></fieldset>';
 }
 function editor(exercises,roster){
  return '<section class="athlys-strength-lab"><h3>Strength Lab — prescription individualisée</h3>'+
    '<p class="muted">Ajoutez autant d’exercices que nécessaire (24 max). Le %1RM est propre à chaque athlète et exige une référence mesurée, non une valeur inventée.</p>'+
    '<div data-strength-rows>'+row(0,exercises,roster)+'</div>'+
    '<button type="button" class="btn secondary" data-action="strength-row-add">＋ Ajouter un exercice</button></section>';
 }
 function collect(form,exercises,roster,records){
  var elements=Array.from(form.querySelectorAll("[data-strength-row]"));
  if(elements.length>MAX)throw new Error("Limite de "+MAX+" exercices par séance.");
  var known=new Map((exercises||[]).map(function(x){return [String(x.id),x]}));
  var allowed=new Set((roster||[]).map(function(x){return String(x.id)}));
  var blocks=[];
  elements.forEach(function(rowEl,index){
   var get=function(n){var el=rowEl.querySelector('[name="'+n+'"]');return el?String(el.value||"").trim():""};
   var exerciseId=get("strength_exercise");
   if(!exerciseId){if(elements.length===1)return;throw new Error("Exercice "+(index+1)+" : sélectionner un exercice.");}
   var ex=known.get(exerciseId);if(!ex)throw new Error("L'exercice choisi ne fait plus partie de la bibliothèque.");
   var athlete=get("strength_athlete")||null;
   if(athlete&&!allowed.has(athlete))throw new Error("Athlète hors du groupe du coach.");
   var sets=parsePositive(get("strength_sets"),"Séries",1,20),reps=parsePositive(get("strength_reps"),"Répétitions",1,100);
   if(!Number.isInteger(sets)||!Number.isInteger(reps))throw new Error("Les séries et répétitions doivent être entières.");
   var mode=get("strength_mode");if(!["kg","percent_1rm"].includes(mode))throw new Error("Mode de charge invalide.");
   var rest=parsePositive(get("strength_rest")||"0","Repos",0,3600);
   var tempo=get("strength_tempo");if(tempo&&!/^[0-9Xx-]{3,30}$/.test(tempo))throw new Error("Tempo invalide.");
   var load={mode:mode,weight_kg:null,target_pct:null,reference_1rm_kg:null,reference_date:null,reference_source:null};
   if(mode==="kg"){
     load.weight_kg=parsePositive(get("strength_kg"),"Charge fixe (kg)",0,1500);
   }else{
     if(!athlete)throw new Error("%1RM individuel : sélectionnez un athlète, pas le groupe entier.");
     load.target_pct=parsePositive(get("strength_pct"),"%1RM",1,100);
     var manual=get("strength_reference"),ref=finite(manual),recent=recentReference(records,athlete,ex.title);
     if(manual!==""){
       ref=parsePositive(manual,"1RM individuel",.5,1500);
       var dated=get("strength_reference_date"),todayISO=new Date().toISOString().slice(0,10),parsedDate=new Date(dated+"T12:00:00Z");
       if(!/^\d{4}-\d{2}-\d{2}$/.test(dated)||Number.isNaN(parsedDate.getTime())||parsedDate.toISOString().slice(0,10)!==dated||dated>todayISO)
         throw new Error(ex.title+" : renseigner une date de mesure réelle, non future, pour ce 1RM.");
       load.reference_date=dated;
       load.reference_source="coach_entered";
     }else if(recent){
       ref=recent.kg;load.reference_date=recent.date;load.reference_source="recorded_test";
     }
     if(ref==null)throw new Error(ex.title+" : enregistrer un test 1RM daté pour l’athlète ou saisir une référence datée.");
     load.reference_1rm_kg=parsePositive(ref,"1RM individuel",.5,1500);
     load.weight_kg=percentLoad(ref,load.target_pct,.5);
     if(load.weight_kg==null)throw new Error("Conversion du %1RM impossible.");
   }
   blocks.push({exercise_id:exerciseId,exercise_title:ex.title,athlete_id:athlete,sets:sets,reps:reps,load:load,rest_seconds:rest,tempo:tempo||null,version:1});
  });
  return blocks;
 }
 function summarize(blocks){
  return (blocks||[]).map(function(b){
   var load=b.load||{},weight=load.weight_kg==null?"à préciser":load.weight_kg+" kg";
   var pct=load.mode==="percent_1rm"?" ("+load.target_pct+" %1RM)":"";
   return String(b.exercise_title||"Exercice")+" — "+b.sets+" × "+b.reps+" · "+weight+pct;
  });
 }
 return Object.freeze({MAX:MAX,percentLoad:percentLoad,recentReference:recentReference,row:row,editor:editor,collect:collect,summarize:summarize});
});
