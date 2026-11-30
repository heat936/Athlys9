(function(){
"use strict";
function mount(el,db,userId){
 if(!el||el.dataset.mounted)return;el.dataset.mounted="1";
 let busy=false;const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const status=node("p","Chargement…");status.setAttribute("role","status");el.append(status);
 const localDate=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
 const q=async p=>{const r=await p;if(r.error)throw r.error;return r.data;};
 const run=async f=>{if(busy||!el.isConnected)return;busy=true;try{await f();if(el.isConnected)await refresh();}catch(e){if(el.isConnected)status.textContent="Action impossible. Vérifie la saisie ou la connexion.";}finally{busy=false;}};
 const button=(label,f)=>{const b=node("button",label);b.type="button";b.className="btn";b.addEventListener("click",()=>run(f));return b;};
 function input(form,label,name,opts){const l=node("label",label);let x;if(Array.isArray(opts)){x=node("select");opts.forEach(([v,t])=>{const o=node("option",t);o.value=v;x.append(o);});}else{x=node("input");x.type=opts;x.value=opts==="date"?localDate():"";if(opts==="date"){x.max=localDate();x.required=true;}}x.name=name;l.append(x);form.append(l);return x;}
 async function refresh(){
  const consent=await q(db.from("cycle_private_consents").select("athlete_id").eq("athlete_id",userId).maybeSingle());
  const rows=consent?await q(db.from("cycle_private_observations").select("id,observed_on,bleeding,onset,discomfort,fatigue").eq("athlete_id",userId).order("observed_on",{ascending:false}).limit(365)):[];
  if(!el.isConnected)return;
  el.replaceChildren(status);status.textContent=consent?"Journal privé. Aucun partage avec le coach ou Quantum.":"Suivi facultatif. Aucun partage automatique. Tu peux supprimer ton historique et retirer ton accord.";
  if(!consent){el.append(button("Activer le suivi menstruel",()=>q(db.from("cycle_private_consents").insert({athlete_id:userId}))));return;}
  const h=window.AthlysPhysiology.history(rows);el.append(node("h3","Historique des règles"),node("p",h.last_observed_start?"Dernier début déclaré : "+h.last_observed_start:"Aucun début déclaré."),node("p",h.interval_min===null?"Pas encore d’intervalle observable.":"Intervalles entre débuts déclarés : "+h.interval_min+" à "+h.interval_max+" jours (historique disponible, pas une prédiction)."));
  const f=node("form");input(f,"Date","observed_on","date");input(f,"Saignement observé","bleeding",[["","Non renseigné"],["none","Absent"],["spotting","Traces"],["light","Léger"],["moderate","Modéré"],["heavy","Abondant"]]);input(f,"Premier jour déclaré","onset",[["false","Non"],["true","Oui"]]);
  const scales=[["","Non renseigné"],["0","Absent"],["1","Léger"],["2","Modéré"],["3","Important"],["4","Très important"]];input(f,"Inconfort","discomfort",scales);input(f,"Fatigue","fatigue",scales);
  const save=node("button","Enregistrer");save.className="btn primary";f.append(save);
  f.addEventListener("submit",e=>{e.preventDefault();const raw=Object.fromEntries(new FormData(f));raw.onset=raw.onset==="true";run(async()=>{const data=window.AthlysPhysiology.normalize(raw,localDate());await q(db.from("cycle_private_observations").insert(data));});});el.append(f);
  const label={none:"Absent",spotting:"Traces",light:"Léger",moderate:"Modéré",heavy:"Abondant"};
  rows.slice(0,30).forEach(r=>{const line=node("div");line.className="list-row";const info=node("div");info.append(node("b",r.observed_on),node("small","Saignement : "+(label[r.bleeding]||"—")+" · Inconfort : "+(r.discomfort??"—")+" · Fatigue : "+(r.fatigue??"—")+(r.onset?" · Début déclaré":"")));line.append(info,button("Supprimer",()=>q(db.from("cycle_private_observations").delete().eq("athlete_id",userId).eq("id",r.id))));el.append(line);});
  el.append(node("p","Pour corriger une journée, supprime son entrée puis enregistre la nouvelle. Ce journal ne prédit ni l’ovulation ni la fertilité."),button("Retirer mon accord et effacer ce journal",async()=>{if(confirm("Effacer définitivement le journal menstruel ?"))await q(db.from("cycle_private_consents").delete().eq("athlete_id",userId));}));
 }
 refresh().catch(()=>{if(el.isConnected)status.textContent="Journal indisponible. Aucune collecte activée."});
}
window.AthlysCycleMobile={mount};
})();
