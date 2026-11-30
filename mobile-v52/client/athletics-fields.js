(function(root){
"use strict";
var groups={
"Sprint":["50 m","60 m","100 m","200 m","300 m","400 m","Relais 4 × 100 m","Relais 4 × 200 m","Relais 4 × 400 m","Relais mixte 4 × 400 m"],
"Haies":["50 m haies","60 m haies","80 m haies","100 m haies","110 m haies","200 m haies","300 m haies","400 m haies"],
"Demi-fond et fond":["600 m","800 m","1 000 m","1 500 m","Mile","2 000 m","3 000 m","5 000 m","10 000 m","3 000 m steeple","2 000 m steeple","Course sur route 5 km","Course sur route 10 km","Semi-marathon","Marathon","100 km","Ultra-fond","Cross-country","Trail","Course en montagne"],
"Marche":["3 000 m marche","5 000 m marche","10 000 m marche","20 km marche","Semi-marathon marche","Marathon marche","35 km marche","50 km marche"],
"Sauts":["Saut en hauteur","Saut à la perche","Saut en longueur","Triple saut"],
"Lancers":["Lancer de poids","Lancer de disque","Lancer de marteau","Lancer de javelot","Lancer de vortex"],
"Épreuves combinées":["Triathlon athlétique","Tétrathlon","Pentathlon","Hexathlon","Heptathlon","Octathlon","Décathlon"],
"Préparation":["Préparation physique générale","Renforcement musculaire","Mobilité et récupération","Technique multisports"]
};
var fieldDefs={
time:["Temps réalisé","s",0.001],splits:["Passage intermédiaire","s",0.001],reps:["Répétitions","",1],recovery:["Récupération entre répétitions","s",1],
height:["Meilleure hauteur","m",0.01],bar:["Hauteur de barre travaillée","m",0.01],attempts:["Essais","",1],
runup:["Longueur d’élan","m",0.1],steps:["Nombre de foulées d’élan","",1],pole:["Longueur de perche","m",0.01],grip:["Hauteur de prise","m",0.01],
distance:["Meilleur jet / saut","m",0.01],implement:["Masse de l’engin","kg",0.01],turns:["Nombre de rotations / appuis","",1],
hurdles:["Nombre de haies","",1],spacing:["Espacement inter-haies","m",0.01],clearance:["Haies franchies","",1],
elevation:["Dénivelé positif","m",1],pace:["Allure moyenne","s/km",1],cadence:["Cadence","pas/min",1],heart:["FC maximale","bpm",1],
segments:["Nombre d’épreuves réalisées","",1],points:["Points combinés","pts",1],carry:["Charge utilisée","kg",0.5]
};
function kind(value){var s=String(value||"").toLocaleLowerCase("fr");if(/perche/.test(s))return"pole";if(/hauteur/.test(s))return"height";if(/longueur|triple saut/.test(s))return"horizontal";if(/poids|disque|marteau|javelot|vortex/.test(s))return"throw";if(/haies/.test(s))return"hurdle";if(/combin|athlon/.test(s))return"combined";if(/marche/.test(s))return"walk";if(/trail|montagne|cross/.test(s))return"trail";if(/relais/.test(s))return"relay";if(/renforcement|physique générale/.test(s))return"strength";if(/mobilité|récupération/.test(s))return"recovery";return"run";}
var fieldGroups={
pole:["height","bar","attempts","runup","steps","pole","grip"],
height:["height","bar","attempts","runup","steps"],
horizontal:["distance","attempts","runup","steps"],
throw:["distance","attempts","implement","turns"],
hurdle:["time","hurdles","spacing","clearance","steps","recovery"],
combined:["segments","points","recovery"],
walk:["time","pace","cadence","heart","elevation"],
trail:["time","pace","elevation","heart"],
relay:["time","splits","reps","recovery"],
strength:["reps","carry","recovery"],
recovery:["recovery"],
run:["time","splits","pace","reps","recovery","heart"]
};
function escapeHTML(s){return String(s==null?"":s).replace(/[&<>"']/g,function(x){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]})}
function options(current){var s='<option value="">Choisir une discipline</option>';Object.keys(groups).forEach(function(group){s+='<optgroup label="'+escapeHTML(group)+'">';groups[group].forEach(function(n){s+='<option value="'+escapeHTML(n)+'"'+(n===current?' selected':'')+'>'+escapeHTML(n)+'</option>'});s+='</optgroup>'});if(current&&!Object.keys(groups).some(function(k){return groups[k].includes(current)}))s+='<option selected value="'+escapeHTML(current)+'">'+escapeHTML(current)+' (historique)</option>';return s}
function disciplineSelect(name,current){return '<label>Discipline<select name="'+escapeHTML(name)+'" data-athletics-discipline>'+options(current||"")+'</select></label>'}
function metricFields(value){var keys=fieldGroups[kind(value)]||fieldGroups.run;return '<section class="athlys-event-metrics" data-athletics-fields><h3>Mesures spécifiques · '+escapeHTML(value||"discipline à sélectionner")+'</h3><p class="muted">Renseigner uniquement les valeurs mesurées. Les champs vides restent non renseignés.</p><div class="form-grid">'+keys.map(function(key){var d=fieldDefs[key];return '<label>'+escapeHTML(d[0])+(d[1]?' ('+escapeHTML(d[1])+')':'')+'<input type="number" inputmode="decimal" name="event_metric_'+key+'" min="0" step="'+d[2]+'"></label>'}).join("")+'</div></section>'}
function refresh(form){var select=form&&form.querySelector('[data-athletics-discipline]'),target=form&&form.querySelector('[data-athletics-fields]');if(select&&target){target.outerHTML=metricFields(select.value);var unit=form.elements.namedItem("volume_unit");if(unit&&!unit.dataset.athleticsTouched){var type=kind(select.value);unit.value=["throw","horizontal","height","pole"].includes(type)?"essais":type==="strength"?"répétitions":type==="recovery"?"min":"km";}}}
function readMetrics(form){var values={};if(!form)return values;form.querySelectorAll('[name^="event_metric_"]').forEach(function(el){if(el.value==="")return;var n=Number(el.value);if(Number.isFinite(n)&&n>=0)values[el.name.slice(13)]=n;});return values;}
function fieldNames(value){return (fieldGroups[kind(value)]||fieldGroups.run).slice()}
root.AthlysAthletics=Object.freeze({groups:groups,kind:kind,fieldNames:fieldNames,disciplineSelect:disciplineSelect,metricFields:metricFields,refresh:refresh,readMetrics:readMetrics});
})(typeof window!=="undefined"?window:globalThis);
