(function(root,factory){
var api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.AthlysMealSession=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
var kinds=["breakfast","lunch","dinner","snack","other"],courses=["starter","main","cheese","dessert","drink","other"],nutrients=["carbs_g","protein_g","fat_g","water_ml","energy_kcal"];
function start(kind,id,now){if(!kinds.includes(kind)||!id)throw Error("Session invalide");return {id:id,kind:kind,started_at:new Date(now).toISOString(),courses:[]};}
function addCourse(s,kind,id,now){if(!courses.includes(kind)||!id||s.courses.length>=12||s.courses.some(c=>c.id===id))throw Error("Étape invalide");var t=new Date(now).toISOString();if(t<s.started_at)throw Error("Date invalide");var c={id:id,kind:kind,observed_at:t,photos:[]};s.courses.push(c);return c;}
function addPhoto(c,photo){if(c.photos.length>=4||!photo||!photo.id||c.photos.some(p=>p.id===photo.id))throw Error("Photo invalide ou limite atteinte");c.photos.push(photo);}
function range(x){if(x===null||x===undefined)return null;if(!x||typeof x!=="object"||![x.low,x.estimate,x.high].every(v=>typeof v==="number"&&Number.isFinite(v)&&v>=0)||x.low>x.estimate||x.estimate>x.high||x.high>50000)throw Error("Estimation invalide");return {low:x.low,estimate:x.estimate,high:x.high};}
function validate(s,response){if(!response||response.session_id!==s.id||typeof response.model_version!=="string"||!response.model_version||!Array.isArray(response.courses))throw Error("Analyse indisponible");var expected=s.courses.filter(c=>c.photos.length);if(!expected.length||expected.length!==response.courses.length)throw Error("Analyse incomplète");var seen=new Set();var rows=response.courses.map(c=>{if(!expected.some(x=>x.id===c.course_id)||seen.has(c.course_id))throw Error("Étape inconnue ou dupliquée");seen.add(c.course_id);var out={course_id:c.course_id,foods:Array.isArray(c.foods)?c.foods.filter(x=>typeof x==="string").slice(0,30).map(x=>x.slice(0,120)):[],portion_basis:"served_estimate"};nutrients.forEach(k=>out[k]=range(c[k]));return out;});return {session_id:s.id,model_version:response.model_version,courses:rows};}
function totals(rows){var out={};nutrients.forEach(k=>{var vals=rows.map(r=>r[k]);out[k]=vals.length&&vals.every(Boolean)?vals.reduce((a,b)=>({low:a.low+b.low,estimate:a.estimate+b.estimate,high:a.high+b.high}),{low:0,estimate:0,high:0}):null;});return out;}
return {start:start,addCourse:addCourse,addPhoto:addPhoto,validate:validate,totals:totals};
});
