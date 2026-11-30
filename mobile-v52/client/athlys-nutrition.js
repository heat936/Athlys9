(function(root,factory){
  var api=factory(); if(typeof module==="object"&&module.exports)module.exports=api;else root.AthlysNutrition=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  var fields={carbs_g:2000,protein_g:1000,fat_g:1000,water_ml:20000};
  function value(v,max){if(v===null||v===undefined||String(v).trim()==="")return null;var n=Number(v);if(!Number.isFinite(n)||n<0||n>max)throw Error("Valeur nutritionnelle invalide.");return n;}
  function normalize(row){
    var t=Date.parse(row.consumed_at);
    if(!Number.isFinite(t))throw Error("Date de consommation invalide.");
    var out={consumed_at:new Date(t).toISOString()};
    Object.keys(fields).forEach(function(k){out[k]=value(row[k],fields[k]);});
    if(Object.keys(fields).every(function(k){return out[k]===null;}))throw Error("Renseigne au moins une mesure.");
    return out;
  }
  function features(rows,cutoff,consent){
    if(consent!==true)return null;
    var t=Date.parse(cutoff);if(!Number.isFinite(t))throw Error("Cutoff invalide.");
    var valid=(rows||[]).filter(function(r){
      var eaten=Date.parse(r.consumed_at),known=Date.parse(r.created_at),updated=Date.parse(r.updated_at||r.created_at);
      return Number.isFinite(eaten)&&Number.isFinite(known)&&Number.isFinite(updated)&&eaten<t&&known<t&&updated<t&&eaten<=known&&updated>=known&&eaten>=t-86400000;
    }).map(normalize);
    var out={nutrition_version:1,records_24h:valid.length};
    [3,24].forEach(function(h){
      var subset=valid.filter(function(r){return Date.parse(r.consumed_at)>=t-h*3600000;});
      Object.keys(fields).forEach(function(k){
        var vals=subset.map(function(r){return r[k];}).filter(function(v){return v!==null;});
        out[k+"_"+h+"h"]=vals.length?vals.reduce(function(a,b){return a+b;},0):null;
        out[k+"_count_"+h+"h"]=vals.length;
      });
    });
    return out;
  }
  return {normalize:normalize,features:features};
});
