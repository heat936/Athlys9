/* Domain-only correlation of a coach's observed intensity and an athlete's own
 * linked RPE. Both scales are 1–10; disagreement is not a diagnosis. */
(function(root,factory){
  "use strict";
  var api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root)root.AthlysDualPerception=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 function score(value,min,max,name){
  if(value===null||value===undefined||value===""||!Number.isInteger(Number(value))||Number(value)<min||Number(value)>max)
    throw new Error("Valeur invalide : "+name);
  return Number(value);
 }
 function optionalScore(value,name){return value===null||value===undefined||value===""?null:score(value,1,5,name);}
 function validate(data){
  if(!data||Boolean(data.event_id)===Boolean(data.program_session_id)||!data.coach_id||!data.athlete_id||data.present_confirmed!==true)
    throw new Error("Présence confirmée et identifiants nécessaires.");
  var notes=String(data.notes||"").trim();
  if(notes.length>2000)throw new Error("Notes trop longues.");
  return {
   event_id:data.event_id?String(data.event_id):null,program_session_id:data.program_session_id?String(data.program_session_id):null,coach_id:String(data.coach_id),athlete_id:String(data.athlete_id),
   present_confirmed:true,observed_rpe:score(data.observed_rpe,1,10,"observed_rpe"),
   execution_score:optionalScore(data.execution_score,"execution_score"),
   technique_score:optionalScore(data.technique_score,"technique_score"),
   engagement_score:optionalScore(data.engagement_score,"engagement_score"),notes:notes
  };
 }
 function compare(athleteRpe,coachRpe){
  var a=Number(athleteRpe),c=Number(coachRpe);
  if(!Number.isFinite(a)||!Number.isFinite(c)||a<1||a>10||c<1||c>10)return null;
  var delta=Math.round((a-c)*100)/100;
  return Object.freeze({athleteRpe:a,coachRpe:c,difference:delta,
   magnitude:Math.abs(delta),status:Math.abs(delta)>=3?"discuss":Math.abs(delta)>=1.5?"review":"aligned",
   interpretation:"Écart descriptif à contextualiser avec le coach, sans diagnostic ni ajustement automatique."});
 }
 return Object.freeze({validate:validate,compare:compare});
});
