(function(){
"use strict";
function mount(el,db,userId,context){
 if(!el||el.dataset.mounted)return;el.dataset.mounted="1";
 function active(){return el.isConnected;}
 function node(tag,txt){var x=document.createElement(tag);if(txt!==undefined)x.textContent=txt;return x;}
 function button(txt,fn){var b=node("button",txt);b.type="button";b.className="btn";b.addEventListener("click",function(){run(fn,b)});return b;}
 async function query(p){var r=await p;if(r.error)throw r.error;return r.data;}
 var status=node("p","Chargement…");status.setAttribute("role","status");status.className="muted";el.append(status);
 async function run(fn,b){if(b)b.disabled=true;try{await fn();if(active())await refresh();}catch(e){if(active())status.textContent="Action impossible. Vérifie ta connexion et réessaie.";}finally{if(b)b.disabled=false;}}
 async function refresh(){
  var consent=await query(db.from("nutrition_consents").select("athlete_id").eq("athlete_id",userId).maybeSingle());
  var rows=consent?await query(db.from("nutrition_entries").select("id,consumed_at,carbs_g,protein_g,fat_g,water_ml").eq("athlete_id",userId).order("consumed_at",{ascending:false}).limit(30)):[];
  var mealRows=consent?await query(db.from("nutrition_meal_sessions").select("id,kind,started_at,courses,analysis").eq("athlete_id",userId).order("started_at",{ascending:false}).limit(30)):[];
  if(!active())return;el.replaceChildren(status);status.textContent=consent?"Journal personnel. Non partagé avec le coach ou Quantum.":"Suivi facultatif. Les données restent privées. Tu peux retirer ton accord et effacer le journal à tout moment.";
  if(!consent){el.append(button("Activer mon journal",async function(){await query(db.from("nutrition_consents").insert({athlete_id:userId}));}));return;}
  var photoJournal=node("section");el.append(photoJournal);if(window.AthlysMealCapture)window.AthlysMealCapture.mount(photoJournal,db,userId,(window.ATHLYS_CONFIG||{}).nutritionVisionPreview===true);
  el.append(node("h3","Sessions repas enregistrées"));mealRows.forEach(function(r){var line=node("div"),info=node("div");line.className="list-row";var names={breakfast:"Petit-déjeuner",lunch:"Déjeuner",dinner:"Dîner",snack:"Collation",other:"Autre"};info.append(node("b",names[r.kind]||"Repas"),node("small",new Date(r.started_at).toLocaleString("fr-FR")+" · "+(r.courses||[]).length+" étape(s)"));line.append(info,button("Supprimer",async function(){await query(db.from("nutrition_meal_sessions").delete().eq("athlete_id",userId).eq("id",r.id));}));el.append(line);});
  if(window.AthlysPhysiology){
   var advice=node("section");advice.append(node("h3","Suggestions autour de la prochaine séance"),node("p","Facultatif, réservé aux adultes. Les suggestions ne sont ni un régime ni une prescription médicale."));
   var opt=node("label","J’ai 18 ans ou plus et souhaite afficher des suggestions pour cette séance"),check=node("input");check.type="checkbox";opt.prepend(check);var list=node("div");advice.append(opt,list);
   check.addEventListener("change",function(){list.replaceChildren();if(!check.checked)return;var suggestions=window.AthlysPhysiology.advice({consent:true,adultConfirmed:true,plannedMinutes:context&&context.plannedMinutes,intenseSession:false});if(!suggestions.length)list.append(node("p","Pas assez de contexte pour proposer un ajustement spécifique."));else suggestions.forEach(function(x){list.append(node("p",x.text));});});
   el.append(advice);
  }
  var manual=node("details");manual.append(node("summary","Saisie manuelle (facultative)"));el.append(manual);
  var f=node("form");var labels=[["consumed_at","Date et heure","datetime-local"],["carbs_g","Glucides (g)","number"],["protein_g","Protéines (g)","number"],["fat_g","Lipides (g)","number"],["water_ml","Boissons (ml)","number"]];
  labels.forEach(function(spec){var label=node("label",spec[1]),input=node("input");input.name=spec[0];input.type=spec[2];if(input.type==="number"){input.min="0";input.step="any";input.placeholder="Facultatif";}else{input.required=true;var now=new Date();input.value=new Date(now-now.getTimezoneOffset()*60000).toISOString().slice(0,16);}label.append(input);f.append(label);});
  var save=node("button","Enregistrer");save.type="submit";save.className="btn primary";f.append(save);
  f.addEventListener("submit",function(e){e.preventDefault();var raw=Object.fromEntries(new FormData(f));run(async function(){raw.consumed_at=new Date(raw.consumed_at).toISOString();var data=window.AthlysNutrition.normalize(raw);if(Date.parse(data.consumed_at)>Date.now())throw Error("Date future");await query(db.from("nutrition_entries").insert(data));},save);});
  manual.append(f);el.append(node("h3","Dernières entrées manuelles"));
  rows.forEach(function(r){var line=node("div");line.className="list-row";var info=node("div");info.append(node("b",new Date(r.consumed_at).toLocaleString("fr-FR")),node("small",labels.slice(1).map(function(s){return s[1]+": "+(r[s[0]]==null?"—":r[s[0]]);}).join(" · ")));line.append(info,button("Supprimer",async function(){await query(db.from("nutrition_entries").delete().eq("athlete_id",userId).eq("id",r.id));}));el.append(line);});
  el.append(button("Retirer mon accord et effacer le journal",async function(){if(window.confirm("Effacer définitivement ton journal nutritionnel ?")){if(window.AthlysMealCapture){window.AthlysMealCapture.clear();await window.AthlysMealCapture.cancelReminders();}await query(db.from("nutrition_consents").delete().eq("athlete_id",userId));}}));
 }
 refresh().catch(function(){if(active())status.textContent="Journal indisponible : aucune donnée enregistrée."});
}
window.AthlysNutritionMobile={mount:mount};
})();
