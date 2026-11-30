(function(root,factory){var api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.AthlysPhysiology=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const day=86400000, validDate=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
function normalize(row,today){
 if(!validDate(row.observed_on)||!validDate(today)||row.observed_on>today)throw Error("Date invalide.");
 const bleeding=row.bleeding||null;if(bleeding!==null&&!["none","spotting","light","moderate","heavy"].includes(bleeding))throw Error("Saignement invalide.");
 const out={observed_on:row.observed_on,bleeding,onset:row.onset===true};
 for(const k of ["discomfort","fatigue"]){const v=row[k];out[k]=v===null||v===undefined||v===""?null:Number(v);if(out[k]!==null&&(!Number.isInteger(out[k])||out[k]<0||out[k]>4))throw Error("Échelle invalide.");}
 if(out.onset&&(!bleeding||bleeding==="none"||bleeding==="spotting"))throw Error("Confirme un début de règles avec un saignement déclaré.");
 if(!out.onset&&bleeding===null&&out.discomfort===null&&out.fatigue===null)throw Error("Renseigne au moins une observation.");
 return out;
}
function history(rows){
 const starts=[...new Set((rows||[]).filter(r=>r.onset===true&&validDate(r.observed_on)).map(r=>r.observed_on))].sort();
 const intervals=starts.slice(1).map((s,i)=>(Date.parse(s)-Date.parse(starts[i]))/day);
 return {observed_starts:starts.length,last_observed_start:starts.at(-1)||null,interval_min:intervals.length?Math.min(...intervals):null,interval_max:intervals.length?Math.max(...intervals):null};
}
function cycleFeatures(rows,cutoff,consent,localDate){
 if(consent!==true)return null;const t=Date.parse(cutoff);
 if(!Number.isFinite(t)||!validDate(localDate))throw Error("Cutoff invalide.");
 const valid=(rows||[]).filter(r=>validDate(r.observed_on)&&r.observed_on<=localDate&&Number.isFinite(Date.parse(r.known_at))&&Date.parse(r.known_at)<t&&r.verified===true);
 const seen=new Set();for(const r of valid){if(seen.has(r.observed_on))throw Error("Observation dupliquée");seen.add(r.observed_on);}
 const last=valid.slice().sort((a,b)=>b.observed_on.localeCompare(a.observed_on))[0];
 const fresh=last&&(Date.parse(localDate)-Date.parse(last.observed_on))/day<=1?last:null;
 const h=history(valid);
 return {cycle_schema:1,days_since_reported_onset:h.last_observed_start?(Date.parse(localDate)-Date.parse(h.last_observed_start))/day:null,bleeding_observed:fresh?fresh.bleeding:null,discomfort:fresh?fresh.discomfort:null,fatigue:fresh?fresh.fatigue:null};
}
function advice(x){
 if(!x||x.consent!==true||x.adultConfirmed!==true)return [];
 if(x.clinicalConcern===true||x.discomfort>=4)return [{id:"review",text:"Si ces symptômes te préoccupent ou gênent tes activités, parle-en à un professionnel de santé qualifié."}];
 const out=[];
 if(x.plannedMinutes>=60||x.intenseSession===true)out.push({id:"fuel",text:"Prévois un repas ou une collation habituelle et des boissons adaptés à ta tolérance autour de la séance."});
 if(x.plannedMinutes>=90)out.push({id:"endurance",text:"Prépare une stratégie de ravitaillement et teste-la à l’entraînement plutôt que le jour de la compétition."});
 if(x.discomfort>=2||x.fatigue>=3)out.push({id:"symptoms",text:"Tiens compte de ton ressenti et échange avec ton encadrement si une adaptation de la séance paraît utile."});
 return out;
}
return {normalize,history,cycleFeatures,advice};
});
