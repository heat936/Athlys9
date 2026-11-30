/* Athlys V6 Training Intelligence: exact-source joins, non-medical descriptive
 * observations, no approximate date-based matching or autonomous prescriptions. */
(function(root,factory){
 "use strict";
 var api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 if(root)root.AthlysTrainingIntelligence=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 function finite(v){return v!==""&&v!==null&&v!==undefined&&Number.isFinite(Number(v))?Number(v):null;}
 function rpe(value){var n=finite(value);return n!==null&&n>=1&&n<=10?n:null;}
 function day(value){
  if(!value)return null;
  var date=String(value).slice(0,10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date)?date:null;
 }
 function inRange(value,now,days){
  var date=day(value);
  if(!date)return false;
  var time=Date.parse(date+"T12:00:00Z"),end=Date.parse(now+"T12:00:00Z");
  return Number.isFinite(time)&&Number.isFinite(end)&&time<=end&&time>=end-(days-1)*86400000;
 }
 function sourceOf(log){
  if(log.calendar_event_id&&log.program_session_id)return null; // ambiguous source
  if(log.calendar_event_id)return "event:"+log.calendar_event_id;
  if(log.program_session_id)return "program:"+log.program_session_id;
  return null;
 }
 function observationSourceOf(review){
  if(review.event_id&&review.program_session_id)return null;
  if(review.event_id)return "event:"+review.event_id;
  if(review.program_session_id)return "program:"+review.program_session_id;
  return null;
 }
 function build(input){
  input=input||{};
  var athleteId=input.athleteId;
  if(!athleteId)throw new Error("ATHLYS_TI_ATHLETE_REQUIRED");
  var now=day(input.asOf||new Date().toISOString()),days=Number(input.days||30);
  if(!now||![7,30,90,180].includes(days))throw new Error("ATHLYS_TI_INVALID_PERIOD");
  var plans=[];
  (input.events||[]).forEach(function(e){
   if(!e||!e.id||(e.athlete_id&&e.athlete_id!==athleteId)||!inRange(e.starts_at,now,days))return;
   plans.push({key:"event:"+e.id,title:String(e.title||"Séance"),date:day(e.starts_at),discipline:String(e.discipline||""),
    plannedRpe:finite(e.planned_intensity),duration:finite(e.duration_minutes),supervised:!!e.coach_supervises,source:"calendar"});
  });
  var programs=new Map((input.programs||[]).filter(function(p){return !p.athlete_id||p.athlete_id===athleteId;}).map(function(p){return [p.id,p]}));
  (input.sessions||[]).forEach(function(s){
   if(!s||!s.id||!programs.has(s.program_id)||!inRange(s.planned_date,now,days))return;
   plans.push({key:"program:"+s.id,title:String(s.title||"Séance"),date:day(s.planned_date),discipline:String(s.discipline||""),
    plannedRpe:finite(s.intensity),duration:finite(s.duration_minutes),supervised:!!s.coach_supervises,source:"program"});
  });
  var logs=(input.logs||[]).filter(function(x){return x&&x.athlete_id===athleteId&&x.created_by===athleteId&&x.completed!==false&&inRange(x.session_date,now,days);});
  var reviews=(input.observations||[]).filter(function(x){return x&&x.athlete_id===athleteId&&x.present_confirmed===true;});
  var mapped=new Map();
  logs.forEach(function(log){
   var key=sourceOf(log);if(!key)return;
   var list=mapped.get(key)||[];list.push(log);mapped.set(key,list);
  });
  var observations=new Map();
  reviews.forEach(function(review){
   var key=observationSourceOf(review);if(!key)return;
   if(!observations.has(key)||String(review.updated_at||review.observed_at||"")>String(observations.get(key).updated_at||observations.get(key).observed_at||""))
    observations.set(key,review);
  });
  var completed=0,paired=0,missing=0,discrepancies=0;
  var rows=plans.map(function(p){
   var logList=(mapped.get(p.key)||[]).slice().sort(function(a,b){return String(b.created_at||"").localeCompare(String(a.created_at||""));});
   var actual=logList.length===1?logList[0]:null,coach=observations.get(p.key)||null;
   var athleteRpe=actual?rpe(actual.rpe):null;
   var coachRpe=coach?rpe(coach.observed_rpe):null;
   var delta=athleteRpe!==null&&coachRpe!==null?Math.round((athleteRpe-coachRpe)*100)/100:null;
   if(actual)completed++;
   if(delta!==null){paired++;if(Math.abs(delta)>=3)discrepancies++;}
   if(p.supervised&&!coach)missing++;
   return Object.freeze({...p,completed:!!actual,athleteRpe:athleteRpe,coachRpe:coachRpe,rpeDifference:delta,
    actualMinutes:actual?finite(actual.duration_minutes):null,executionScore:coach?finite(coach.execution_score):null,
    techniqueScore:coach?finite(coach.technique_score):null,engagementScore:coach?finite(coach.engagement_score):null,
    reviewPending:p.supervised&&!coach,unlinkedLogs:logList.length>1?logList.length-1:0});
  }).sort(function(a,b){return b.date.localeCompare(a.date)||a.key.localeCompare(b.key)});
  var linked=new Set(rows.map(function(r){return r.key}));
  var unlinked=logs.filter(function(log){var k=sourceOf(log);return !k||!linked.has(k)}).length;
  var pairedRows=rows.filter(function(row){return row.rpeDifference!==null;});
  var pairedDays=new Set(pairedRows.map(function(row){return row.date;}));
  var meanDifference=pairedRows.length?Math.round(100*pairedRows.reduce(function(sum,row){return sum+row.rpeDifference;},0)/pairedRows.length)/100:null;
  var dateDelta=function(date){
   var sameDay=pairedRows.filter(function(row){return row.date===date;});
   return sameDay.reduce(function(sum,row){return sum+row.rpeDifference;},0)/sameDay.length;
  };
  var differenceChange=pairedDays.size>1?Math.round(100*(dateDelta(pairedRows[0].date)-dateDelta(pairedRows.at(-1).date)))/100:null;
  return Object.freeze({athleteId:athleteId,days:days,asOf:now,planned:rows.length,completed:completed,
   pairedRpe:paired,meanDifference:meanDifference,differenceChange:differenceChange,notableDifferences:discrepancies,supervisedMissingObservation:missing,
   unlinkedActualSessions:unlinked,rows:Object.freeze(rows)});
 }
 function proposals(report){
  if(!report||!Array.isArray(report.rows))throw new Error("ATHLYS_TI_REPORT_REQUIRED");
  var differences=report.rows.filter(function(x){return x.rpeDifference!==null&&Math.abs(x.rpeDifference)>=3;});
  var unresolved=report.rows.filter(function(x){return x.reviewPending;});
  var incomplete=report.rows.filter(function(x){return x.completed&&x.athleteRpe===null;});
  var reasons=[];
  if(differences.length)reasons.push(differences.length+" séance(s) avec écart de perception à discuter");
  if(unresolved.length)reasons.push(unresolved.length+" bilan(s) coach en attente");
  if(incomplete.length)reasons.push(incomplete.length+" RPE athlète absent(s)");
  return Object.freeze({
   mode:"coach-review-only",missingData:reasons.length?reasons:["Aucun signal particulier sur la période"],
   scenarioOptions:Object.freeze([
    {id:"decrease",label:"Alléger",description:"Examiner une réduction de volume ou d'intensité si le contexte la justifie"},
    {id:"adjust",label:"Adapter",description:"Réorganiser le contenu technique et les récupérations après échange"},
    {id:"increase",label:"Renforcer",description:"Envisager une progression uniquement après vérification de la récupération et de la qualité"}
   ].map(function(x){return Object.freeze({...x,requiresCoachApproval:true,automaticallyApplied:false})})),
   rationale:"Suggestions de discussion, pas de diagnostic ni de modification automatique d'entraînement."
  });
 }
 return Object.freeze({build:build,proposals:proposals,sourceOf:sourceOf});
});
