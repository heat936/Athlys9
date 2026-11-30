/* Athlys Excel Intelligence 1.0 — deterministic, local, explainable intake.
 * No raw workbook upload. No cohort/research training without separate consent. */
(function(root,factory) {
  "use strict";
  var api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root)root.AthlysTrainingIntelligence=api;
})(typeof window!=="undefined"?window:globalThis,function(){
  "use strict";
  var MAX_ROWS=200,MAX_FILE_BYTES=8*1024*1024,MAX_SHEETS=12;
  var FIELDS={
    date:["date","jour","date seance","date entrainement","training date","session date","datum"],
    title:["seance","séance","entrainement","entraînement","training","session","exercice","workout","contenu","objectif","description seance"],
    discipline:["discipline","specialite","spécialité","sport","epreuve","épreuve","event"],
    duration:["duree","durée","duree min","durée min","duree minutes","duration","duration min","temps entrainement","temps total","minutes","time min","temps min","duree h"],
    rpe:["rpe","srpe","s rpe","rpe reel","rpe réalisé","rpe ressenti","perception effort","effort percu","effort perçu","intensite ressentie","intensité ressentie","ressenti seance","session rpe"],
    plannedRpe:["rpe prevu","rpe prévu","rpe planifie","rpe planifié","rpe cible","planned rpe","target rpe","rpe objectif","rpe programme","intensite cible","intensité cible"],
    hrAvg:["fc moy","fc moyenne","fc moyenne bpm","frequence cardiaque moyenne","fréquence cardiaque moyenne","average hr","avg hr","avg heart rate","heart rate average","hr avg"],
    hrMax:["fc max","frequence cardiaque max","fréquence cardiaque max","max hr","max heart rate","hr max"],
    distance:["distance","distance km","kilometrage","kilométrage","kilometres","kilomètres","km","distance m"],
    volume:["volume","charge externe","tonnage","tonnes","volume total"],
    volumeUnit:["unite","unité","volume unit","unite volume","unit"],
    sessionType:["type","type de seance","type de séance","session type","categorie","catégorie"],
    completed:["realise","réalisé","fait","termine","terminé","completed","status","statut","prevu realise"],
    athlete:["athlete","athlète","nom athlete","nom athlète","sportif","player","joueur"],
    notes:["note","notes","commentaire","commentaires","observations","consignes","details","détails"],
    sprintTime:["temps sprint","temps sprint s","sprint seconds","sprint time","chrono","chrono s"],
    jumpCount:["nombre de sauts","sauts","jump count","nombre sauts"]
  };
  function clean(v){return String(v==null?"":v).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[_/()\[\].:]+/g," ").replace(/\s+/g," ").trim()}
  function value(v){return v==null?"":String(v).trim()}
  function esc(v){return value(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
  function columnName(v){var x=clean(v);if(!x)return null;
    if(/^(?:rpe (?:prevu|planifie|cible|objectif|programme)|planned rpe|target rpe|intensite cible)(?: |$)/.test(x))return "plannedRpe";
    for(var key of Object.keys(FIELDS)){
      for(var alias of FIELDS[key]){
        var a=clean(alias);
        if(x===a || x.startsWith(a+" ")&&(key==="date"||key==="duration"||key==="distance"||key==="hrAvg"||key==="hrMax"||key==="rpe"))return key;
      }
    }
    return null;
  }
  function detectHeader(rows) {
    var best=null;
    for(var i=0;i<Math.min(12,rows.length);i++){
      var mapping={},score=0;
      (rows[i]||[]).forEach(function(cell,j){var key=columnName(cell);if(key&&!Object.prototype.hasOwnProperty.call(mapping,key)){mapping[key]=j;score+=key==="date"?5: key==="title"?3:key==="duration"||key==="rpe"?2:1}});
      if(Object.keys(mapping).length>=2&&mapping.date!==undefined&&(best===null||score>best.score))best={index:i,mapping,score};
    }
    return best;
  }
  function excelDate(num){
    var n=Number(num);
    if(!Number.isFinite(n)||n<1||n>200000)return null;
    var whole=Math.floor(n),milliseconds=Date.UTC(1899,11,31)+(whole>=60?whole-1:whole)*86400000;
    var iso=new Date(milliseconds).toISOString().slice(0,10);
    return iso;
  }
  function asDate(v){
    if(v instanceof Date&&!Number.isNaN(v.getTime()))return v.toISOString().slice(0,10);
    var s=value(v);
    if(!s)return null;
    if(/^\d{1,5}(?:\.\d+)?$/.test(s)&&+s>=20000)return excelDate(s);
    var parts;
    if((parts=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]|$)/)))s=parts[1]+"-"+parts[2].padStart(2,"0")+"-"+parts[3].padStart(2,"0");
    else if((parts=s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/))){
      var year=parts[3].length===2?"20"+parts[3]:parts[3];
      s=year+"-"+parts[2].padStart(2,"0")+"-"+parts[1].padStart(2,"0");
    }
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
    var date=new Date(s+"T12:00:00Z");
    return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===s?s:null;
  }
  function numeric(v,min,max){
    if(v===null||v===undefined||String(v).trim()==="")return null;
    var n=Number(String(v).replace(/\s/g,"").replace(",",".").replace(/(?:km|bpm|minutes|min|kg|w)$/i,""));
    return Number.isFinite(n)&&n>=min&&n<=max?n:null;
  }
  function duration(v,header){
    if(v===null||v===undefined||value(v)==="")return null;
    var s=value(v).toLowerCase().replace(",",".");
    var hh=s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if(hh)return numeric((+hh[1])*60+(+hh[2])+(+hh[3]||0)/60,1,900);
    var h=s.match(/^(\d+(?:\.\d+)?)\s*h(?:eures?)?$/);
    if(h)return numeric(Number(h[1])*60,1,900);
    var n=numeric(s,0,900);
    if(n!==null&&clean(header).includes("duree h"))n*=60;
    return numeric(n,1,900);
  }
  function distance(v,header){var n=numeric(v,0,1000);if(n===null)return null;return clean(header).includes("distance m")?n/1000:n}
  function inferTraining(title){
    var s=value(title);
    var rep=s.match(/\b(\d{1,2})\s*[x×]\s*(\d{2,4})\s*m\b/i);
    return rep?{repetitions:+rep[1],distance_m:+rep[2],distance_km:+rep[1]*+rep[2]/1000}:{};
  }
  function completion(v){
    var s=clean(v);
    if(!s)return null;
    if(/^(false|non|no|0|prevu|planifie|a faire|programme|planned)$/.test(s))return false;
    if(/^(true|oui|yes|1|fait|realise|termine|done|completed|complete)$/.test(s))return true;
    return null;
  }
  function normalizeSheets(sheets){
    if(!Array.isArray(sheets))throw Error("Aucune feuille lisible.");
    if(sheets.length>MAX_SHEETS)throw Error("Classeur trop volumineux : 12 feuilles maximum.");
    var records=[],warnings=[],totalRows=0,mapped=[],athletes=new Set();
    for(var sheet of sheets){
      var cells=sheet.rows||[],head=detectHeader(cells);
      if(!head){warnings.push("Feuille "+value(sheet.name).slice(0,50)+" : colonnes Date + Séance/Durée/RPE introuvables.");continue}
      var rawHead=cells[head.index]||[],m=head.mapping,valid=0,skipped=0;
      for(var i=head.index+1;i<cells.length;i++){
        if(records.length>=MAX_ROWS){warnings.push("Limite de "+MAX_ROWS+" séances : les lignes suivantes n'ont pas été lues.");break}
        var row=cells[i]||[];
        if(!row.some(x=>value(x)!==""))continue;
        totalRows++;
        function at(k){return m[k]===undefined?"":row[m[k]]}
        var date=asDate(at("date")),title=value(at("title")).slice(0,120),disc=value(at("discipline")).slice(0,80);
        var mins=duration(at("duration"),rawHead[m.duration]||"");
        var rpe=numeric(at("rpe"),1,10),plannedRpe=numeric(at("plannedRpe"),1,10),hrAvg=numeric(at("hrAvg"),30,240),hrMax=numeric(at("hrMax"),30,260);
        var km=distance(at("distance"),rawHead[m.distance]||"");
        var vol=numeric(at("volume"),0,10000000),volUnit=value(at("volumeUnit")).slice(0,24);
        var athlete=value(at("athlete")).slice(0,100),type=value(at("sessionType")).slice(0,60);
        var done=completion(at("completed"));
        if(!date||(!title&&mins===null)||hrAvg!==null&&hrMax!==null&&hrAvg>hrMax||(value(at("rpe"))!==""&&rpe===null)||(value(at("duration"))!==""&&mins===null)||(value(at("plannedRpe"))!==""&&plannedRpe===null)){skipped++;warnings.push("Ligne "+(i+1)+" (« "+esc(sheet.name)+" ») : date, intitulé, durée, RPE ou fréquence cardiaque incohérents.");continue}
        if(!title)title=(disc||"Séance")+" — "+date;
        var inference=inferTraining(title);
        if(km===null&&inference.distance_km)km=inference.distance_km;
        var note=value(at("notes")).slice(0,500);
        if(athlete)athletes.add(clean(athlete));
        var quality=Math.min(1,Math.round((.4+.15*(mins!==null)+.2*(rpe!==null)+.1*(!!disc)+.1*(hrAvg!==null)+.05*(!!title))*100)/100);
        records.push({date,title,discipline:disc,minutes:mins,rpe,plannedRpe,hrAvg,hrMax,distanceKm:km,
          volume:vol,volumeUnit:volUnit,sessionType:type,notes:note,athlete,
          completed:done===null?false:done,sourceSheet:value(sheet.name).slice(0,80),
          sourceRow:i+1,quality,training:inference,selected:true});
        valid++;
      }
      mapped.push({name:value(sheet.name).slice(0,80),columns:m,valid,skipped});
      if(records.length>=MAX_ROWS)break;
    }
    return {records,warnings:warnings.slice(0,60),mapped,totalRows,hasMultipleAthletes:athletes.size>1,
      distinctAthletes:athletes.size,eligibleResearch:records.filter(r=>r.completed&&r.minutes!==null&&r.rpe!==null&&r.quality>=.8).length};
  }
  function chooseDelimiter(first){var opts=[";","\t",","];return opts.sort((a,b)=>first.split(b).length-first.split(a).length)[0]}
  function parseCSV(text){
    var input=String(text||"").replace(/^\ufeff/,"");
    if(input.length>5*1024*1024)throw Error("CSV trop volumineux.");
    var delimiter=chooseDelimiter((input.split(/\r?\n/)[0]||"").slice(0,1000));
    var rows=[],row=[],cell="",quoted=false;
    for(var i=0;i<input.length;i++){
      var c=input[i];
      if(c==='"'){if(quoted&&input[i+1]==='"'){cell+='"';i++}else quoted=!quoted;continue}
      if(!quoted&&c===delimiter){row.push(cell);cell="";continue}
      if(!quoted&&(c==="\n"||c==="\r")){if(c==="\r"&&input[i+1]==="\n")i++;row.push(cell);if(row.some(x=>value(x)!==""))rows.push(row);row=[];cell="";continue}
      cell+=c;
    }
    if(quoted)throw Error("Guillemets CSV non refermés.");
    row.push(cell);if(row.some(x=>value(x)!==""))rows.push(row);
    if(rows.length>3000)throw Error("CSV limité à 3000 lignes.");
    return [{name:"CSV",rows}];
  }
  function toLog(r,athleteId,creatorId,fingerprint){
    var metrics={source:"athlys_excel_v1",excel_fingerprint:fingerprint,
      data_quality:r.quality,parser:"athlys_excel_1.0",observed:!!r.completed};
    if(r.training.repetitions)metrics.repetitions=r.training.repetitions;
    if(r.plannedRpe!=null && r.plannedRpe>=1 && r.plannedRpe<=10)metrics.planned_rpe=r.plannedRpe;
    return {athlete_id:athleteId,created_by:creatorId,session_date:r.date,title:r.title,
      discipline:r.discipline,session_type:r.sessionType||"training",duration_minutes:r.minutes,
      rpe:r.rpe,distance_km:r.distanceKm,average_heart_rate:r.hrAvg,max_heart_rate:r.hrMax,
      volume:r.volume,volume_unit:r.volumeUnit,notes:r.notes,completed:!!r.completed,metrics};
  }
  function sampleSummary(rows){
    var valid=rows.filter(r=>r.selected),eligible=valid.filter(r=>r.completed&&r.rpe!=null&&r.minutes!=null);
    var paired=eligible.filter(r=>r.plannedRpe!=null).length;
    return {count:valid.length,complete:valid.filter(r=>r.completed).length,modelEligible:eligible.length,pairedRpe:paired,
      minutes:valid.reduce((a,r)=>a+(r.minutes||0),0),sessionLoad:Math.round(eligible.reduce((a,r)=>a+r.minutes*r.rpe,0))};
  }
  return {MAX_ROWS,MAX_FILE_BYTES,MAX_SHEETS,FIELDS,clean,esc,asDate,duration,parseCSV,normalizeSheets,toLog,sampleSummary,detectHeader,excelDate};
});