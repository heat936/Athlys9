/* Athlys Excel Intake — same UI for coach and athlete, backend guarded by Supabase RLS.
 * This code NEVER uploads the source spreadsheet, and it NEVER starts model training. */
(function(root){
 "use strict";
 var engine=root.AthlysTrainingIntelligence,reader=root.AthlysXlsxReader;
 var ctx=null,state={rows:[],warnings:[],busy:false,status:"",fileName:"",sheetCount:0,consent:false,previewPage:0,
     researchStatus:null,consentLoadedFor:"",ready:false,target:"",editing:false,imported:0,skipped:0,loadedFor:""};
 var HTML_LIMIT=30;
 function h(s){return engine.esc(s)}
 function renderCard(context){
   ctx=context;
   Promise.resolve().then(loadResearchStatus);
   if(!ctx||!ctx.client||!ctx.owner)return "";
   if(ctx.coach){
     var choices=(ctx.athletes||[]).filter(a=>a&&a.id).map(a=>'<option value="'+h(a.id)+'" '+(a.id===state.target?'selected':'')+'>'+h(a.full_name||"Athlète")+'</option>').join("");
     if(!(ctx.athletes||[]).some(a=>a.id===state.target))state.target=ctx.athletes&&ctx.athletes[0]&&ctx.athletes[0].id||"";
   }else{state.target=ctx.owner}
   if(state.loadedFor!==ctx.owner){state.loadedFor=ctx.owner;state.rows=[];state.warnings=[];state.researchStatus=null;state.consentLoadedFor="";state.consent=false;state.status=""}
   var athleteSelect=ctx.coach?'<label for="athlys-excel-athlete">Athlète destinataire<select id="athlys-excel-athlete" data-excel-target required>'+
     (ctx.athletes||[]).filter(a=>a&&a.id).map(a=>'<option value="'+h(a.id)+'" '+(a.id===state.target?'selected':'')+'>'+h(a.full_name||"Athlète")+'</option>').join("")+'</select></label>':
     '<p class="muted">Les séances sont enregistrées dans ton journal personnel. Le coach relié ne voit que ce qui lui est autorisé.</p>';
   var noAthlete=ctx.coach&&!(ctx.athletes||[]).length;
   return '<section class="excel-intake" aria-labelledby="excel-import-title">'+
     '<div class="excel-header"><div><span class="excel-eyebrow">IMPORT INTELLIGENT · ATHLYS QUANTUM</span><h3 id="excel-import-title">Importer mon fichier d’entraînement</h3></div>'+
     '<span class="excel-pill">Lecture privée sur cet appareil</span></div>'+
     '<p>Fichier <strong>.xlsx</strong> Excel ou <strong>.csv</strong> : reconnaissance des dates, disciplines, séances, durées, RPE prévu et observé, FC et volumes. Aucun fichier brut n’est envoyé au serveur. Sans statut explicite, les séances restent « non réalisées » jusqu’à ta validation.</p>'+
     '<p class="muted">L’import alimente le suivi individuel, pas un diagnostic. Les données collectives restent soumises à consentement et à revue qualité.</p>'+
     athleteSelect+
     (noAthlete?'<p role="alert" class="excel-warning">Associe d’abord un athlète à ton espace coach pour éviter un rattachement incorrect.</p>':"")+
     '<label class="excel-upload" for="athlys-excel-file"><span>Déposer ou choisir un fichier Excel</span><small>8 Mo maximum · 12 feuilles · 200 séances par import · format XLSX / CSV</small>'+
     '<input id="athlys-excel-file" type="file" data-excel-file accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" '+(noAthlete?"disabled":"")+'></label>'+
     '<div id="athlys-excel-preview" class="excel-preview" aria-live="polite"></div>'+
     (!ctx.coach?'<div class="excel-consent">'+
       '<h4>Contribution volontaire au dataset général</h4>'+
       '<p>Tu peux autoriser séparément l’utilisation de caractéristiques numériques de tes séances pour préparer de futurs modèles Athlys. Jamais ton nom, le classeur ni les notes libres. Les caractéristiques restent pseudonymisées par un identifiant technique, donc non anonymes. Les exemples restent en attente de validation, sans entraînement automatique.</p>'+
       '<label><input type="checkbox" data-excel-research '+(state.consent?'checked':'')+'> Je consens à l’enrichissement du dataset de recherche Athlys à partir de mes séances importées.</label>'+
       '<small id="athlys-excel-research-status" role="status">Vérification de ton autorisation de recherche…</small>'+
     '<small>Facultatif. Si ton autorisation est déjà active, elle s’applique aux nouveaux imports jusqu’au retrait. La suppression concerne les exemples en attente, pas les modèles déjà entraînés.</small>'+
       '<div><button type="button" class="btn secondary" data-excel-revoke>Retirer mon autorisation de recherche</button></div>'+
       '</div>':'<p class="muted">Un entraîneur ne peut pas donner le consentement de recherche au nom d’un athlète.</p>')+
     '<p id="athlys-excel-status" class="excel-status" role="status" aria-live="polite">'+h(state.status)+'</p></section>';
 }
 function loadResearchStatus(){
   if(!ctx||ctx.coach||!ctx.owner||!ctx.client||typeof ctx.client.from!=="function"||state.consentLoadedFor===ctx.owner)return;
   var id=ctx.owner,client=ctx.client;state.consentLoadedFor=id;
   Promise.resolve().then(function(){return client.from("athlys_excel_ml_consents").select("general_dataset").eq("athlete_id",id).maybeSingle()})
     .then(function(res){
       if(!ctx||ctx.owner!==id)return;
       if(res.error)throw res.error;
       state.researchStatus=!!(res.data&&res.data.general_dataset);
       var el=document.querySelector("#athlys-excel-research-status");
       if(el)el.textContent=state.researchStatus?"Autorisation actuellement active : tes futurs imports éligibles rejoindront la file privée.":"Autorisation actuellement inactive : aucun enrichissement du dataset général.";
     }).catch(function(){
       if(ctx&&ctx.owner===id){state.researchStatus=null;state.consentLoadedFor="";var el=document.querySelector("#athlys-excel-research-status");if(el)el.textContent="Statut non vérifiable : vérifie ta connexion avant de contribuer à la recherche.";}
     });
 }
 function update(){var container=document.querySelector("#athlys-excel-preview");if(!container)return;
   if(!state.rows.length){container.innerHTML="";return}
   var result=engine.sampleSummary(state.rows),hasMulti=state.detectedMultiple;
   var totalPages=Math.ceil(state.rows.length/HTML_LIMIT);
   state.previewPage=Math.min(Math.max(0,state.previewPage||0),totalPages-1);
   var start=state.previewPage*HTML_LIMIT;
   var warnings=state.warnings.slice(0,8).map(x=>'<li>'+h(x)+'</li>').join("");
   var table=state.rows.slice(start,start+HTML_LIMIT).map((r,idx)=>{var i=start+idx;return      '<tr><td><input type="checkbox" data-excel-select data-index="'+i+'" aria-label="Importer la ligne '+(i+1)+'" '+(r.selected?"checked":"")+'></td>'+
     '<td><input aria-label="Date ligne '+(i+1)+'" type="date" data-excel-edit="date" data-index="'+i+'" value="'+h(r.date)+'"></td>'+
     '<td><input aria-label="Séance ligne '+(i+1)+'" type="text" maxlength="120" data-excel-edit="title" data-index="'+i+'" value="'+h(r.title)+'"></td>'+
     '<td><input aria-label="Discipline ligne '+(i+1)+'" type="text" maxlength="80" data-excel-edit="discipline" data-index="'+i+'" value="'+h(r.discipline)+'"></td>'+
     '<td><input aria-label="Durée ligne '+(i+1)+' en minutes" type="number" min="1" max="900" step="0.1" data-excel-edit="minutes" data-index="'+i+'" value="'+(r.minutes??"")+'"></td>'+
     '<td><input aria-label="RPE prévu ligne '+(i+1)+'" type="number" min="1" max="10" step="0.1" data-excel-edit="plannedRpe" data-index="'+i+'" value="'+(r.plannedRpe??"")+'"></td>'+
     '<td><input aria-label="RPE ressenti ligne '+(i+1)+'" type="number" min="1" max="10" step="0.1" data-excel-edit="rpe" data-index="'+i+'" value="'+(r.rpe??"")+'"></td>'+
     '<td><input type="checkbox" data-excel-done data-index="'+i+'" aria-label="Séance réalisée ligne '+(i+1)+'" '+(r.completed?'checked':'')+'></td><td>'+Math.round(r.quality*100)+' %</td></tr>'
   }).join("");
   container.innerHTML='<div class="excel-summary"><b>'+result.count+' séance(s) sélectionnée(s)</b><span>'+result.complete+' réalisées</span><span>'+result.pairedRpe+' paires RPE prévu/ressenti</span><span>'+result.modelEligible+' candidat(s) numériques à vérifier</span></div>'+
      '<p class="muted">Fichier : '+h(state.fileName)+'. Vérifie les colonnes et corrige les valeurs avant de confirmer. Parcours chaque page de l’aperçu, vérifie le RPE prévu et ressenti ainsi que le statut réel de chaque séance.</p>'+
      (hasMulti?'<p class="excel-warning" role="alert">Plusieurs noms d’athlètes ont été détectés : sépare le fichier par athlète avant d’importer. Aucun rattachement automatique par nom.</p>':"")+
      (warnings?'<details class="excel-warnings"><summary>'+state.warnings.length+' avertissement(s) de lecture</summary><ul>'+warnings+'</ul></details>':"")+
      '<div class="excel-table-scroll"><table class="excel-table"><thead><tr><th>Choisir</th><th>Date</th><th>Entraînement</th><th>Discipline</th><th>Durée min</th><th>RPE prévu</th><th>RPE ressenti</th><th>Réalisée</th><th>Qualité</th></tr></thead><tbody>'+table+'</tbody></table></div>'+
      (totalPages>1?'<div class="excel-pagination" role="group" aria-label="Parcourir les lignes importées"><button class="btn secondary" type="button" data-excel-page="previous" '+(state.previewPage===0?'disabled':'')+'>Précédentes</button><span>Page '+(state.previewPage+1)+' / '+totalPages+' · lignes '+(start+1)+' à '+Math.min(start+HTML_LIMIT,state.rows.length)+' sur '+state.rows.length+'</span><button class="btn secondary" type="button" data-excel-page="next" '+(state.previewPage===totalPages-1?'disabled':'')+'>Suivantes</button></div>':"")+
      '<div class="excel-actions"><button type="button" class="btn secondary" data-excel-complete-all>Marquer les séances sélectionnées comme réalisées</button><button type="button" class="btn primary" data-excel-import '+(state.busy||hasMulti?'disabled':'')+'>'+ (state.busy?"Import en cours…":"Confirmer et importer "+result.count+" séance(s)")+'</button>'+
      '<button type="button" class="btn secondary" data-excel-clear>Annuler l’import</button></div>';
 }
 function status(x){state.status=String(x||"").slice(0,280);var el=document.querySelector("#athlys-excel-status");if(el)el.textContent=state.status}
 async function loadFile(file){
   if(state.busy)return;
   state.rows=[];state.warnings=[];state.detectedMultiple=false;state.previewPage=0;state.fileName="";update();
   if(!file)return;
   if(!/\.(xlsx|csv)$/i.test(file.name||"")){status("Format non accepté : exporte le classeur en .xlsx ou .csv (pas .xls, .xlsm ni macros).");return}
   if(!file.size||file.size>engine.MAX_FILE_BYTES){status("Fichier vide ou dépassant 8 Mo.");return}
   state.busy=true;status("Lecture et reconnaissance des séances en cours…");
   try{
     var sheets=/\.csv$/i.test(file.name)?engine.parseCSV(await file.text()):await reader.read(file);
     var parsed=engine.normalizeSheets(sheets);
     state.rows=parsed.records;state.warnings=parsed.warnings;state.fileName=file.name.slice(0,120);
     state.sheetCount=sheets.length;state.detectedMultiple=parsed.hasMultipleAthletes;
     status(parsed.records.length?parsed.records.length+" séance(s) reconnue(s). Contrôle les données avant de les enregistrer.":"Aucune séance reconnue : une colonne Date et des colonnes Séance, Durée ou RPE sont nécessaires.");
   }catch(e){status("Lecture interrompue : "+String(e&&e.message||e).slice(0,220));state.rows=[]}
   finally{state.busy=false;update()}
 }
 async function sha256(s){
   if(!root.crypto||!root.crypto.subtle)throw Error("Navigation sécurisée HTTPS requise pour vérifier les doublons.");
   var digest=await root.crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));
   return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,"0")).join("");
 }
 async function authorizeUser(){
   if(!ctx||!ctx.client)throw Error("Session indisponible.");
   var response=await ctx.client.auth.getUser();
   if(response.error||!response.data?.user?.id||response.data.user.id!==ctx.owner)throw Error("Session expirée : reconnecte-toi.");
   return response.data.user.id;
 }
 async function grantConsent(value){
   var user=await authorizeUser();
   if(ctx.coach)throw Error("Le consentement est réservé à l’athlète.");
   var r=await ctx.client.from("athlys_excel_ml_consents").upsert({athlete_id:user,general_dataset:!!value,consent_version:"2026-11-excel-v1"},{onConflict:"athlete_id"});
   if(r.error)throw Error("Consentement non enregistré : "+(r.error.code||r.error.message));
   state.researchStatus=!!value;var el=document.querySelector("#athlys-excel-research-status");if(el)el.textContent=value?"Autorisation activée.":"Autorisation retirée.";
 }
 async function revoke(){
   if(state.busy||!ctx||ctx.coach)return;
   state.busy=true;
   try{await grantConsent(false);state.consent=false;status("Participation au dataset retirée. Les exemples non entraînés sont purgés côté serveur.");var cb=document.querySelector("[data-excel-research]");if(cb)cb.checked=false}
   catch(e){status(String(e.message||e))}finally{state.busy=false}
 }
 async function save(){
   if(state.busy||!ctx||!state.rows.length)return;
   if(!navigator.onLine){status("Reconnecte-toi pour importer les séances : aucun fichier n'a été transmis.");return}
   if(state.detectedMultiple){status("Import bloqué : ce fichier mélange plusieurs athlètes.");return}
   var selected=state.rows.filter(r=>r.selected);
   if(!selected.length){status("Sélectionne au moins une séance.");return}
   if(ctx.coach && !(ctx.athletes||[]).some(a=>a.id===state.target)){status("Cet athlète n’est pas relié à ton compte coach.");return}
   if(!ctx.coach&&state.target!==ctx.owner){status("Le compte athlète ne peut importer que son propre journal.");return}
   for(var r of selected)if(!engine.asDate(r.date)||!String(r.title||"").trim()||
     r.minutes!==null&&engine.duration(r.minutes,"minutes")===null||
     r.rpe!==null&&engine.duration(r.rpe,"minutes")===null||
     r.rpe!==null&&(Number(r.rpe)<1||Number(r.rpe)>10)||
     r.plannedRpe!==null&&(Number(r.plannedRpe)<1||Number(r.plannedRpe)>10)){
     status("Valeur à corriger à la ligne "+r.sourceRow+" : date, titre, durée (1–900 min), RPE prévu ou ressenti (1–10).");return
   }
   state.busy=true;update();status("Vérification des doublons et enregistrement sécurisé…");
   var count=0,skipped=0;
   try{
     var actor=await authorizeUser(),athleteId=ctx.coach?state.target:actor;
     var minDate=selected.reduce((x,r)=>x<r.date?x:r.date,selected[0].date),maxDate=selected.reduce((x,r)=>x>r.date?x:r.date,selected[0].date);
     var old=await ctx.client.from("training_logs").select("metrics").eq("athlete_id",athleteId).gte("session_date",minDate).lte("session_date",maxDate).limit(2000);
     if(old.error)throw old.error;
     if(old.data.length>=2000)throw Error("Historique trop dense pour garantir l'absence de doublons. Réduis la période du fichier.");
     var existing=new Set((old.data||[]).map(x=>x.metrics&&x.metrics.excel_fingerprint).filter(Boolean)),pending=[];
     for(var r of selected){
       var source=JSON.stringify([athleteId,r.date,r.title,r.discipline,r.minutes,r.plannedRpe,r.rpe,r.hrAvg,r.hrMax,r.distanceKm,r.volume,r.completed]);
       var fp=await sha256(source);
       if(existing.has(fp)){skipped++;continue}
       existing.add(fp);pending.push(engine.toLog(r,athleteId,actor,fp));
     }
     for(var i=0;i<pending.length;i+=20){
       var batch=pending.slice(i,i+20);
       var result=await ctx.client.from("training_logs").insert(batch);
       if(result.error && result.error.code==="23505"){
         // Race/overlapping files: isolate unique conflicts instead of duplicating rows.
         for(var row of batch){
           var one=await ctx.client.from("training_logs").insert(row);
           if(one.error&&one.error.code==="23505"){skipped++;continue}
           if(one.error)throw one.error;count++;
         }
       }else if(result.error)throw result.error;
       else count+=batch.length;
     }
     if(!ctx.coach&&state.consent){
       try{await grantConsent(true)}
       catch(e){status("Séances enregistrées, mais contribution au dataset non activée : "+e.message)}
     }
     state.imported+=count;state.skipped+=skipped;
     state.rows=[];state.warnings=[];state.fileName="";state.detectedMultiple=false;
     update();
     if(ctx.onSaved)await ctx.onSaved();
     status(count+" séance(s) enregistrée(s), "+skipped+" doublon(s) ignoré(s). "+(ctx.coach?"L'athlète reste seul maître de son consentement au dataset.":"Seules les données autorisées peuvent rejoindre les exemples en attente de validation."));
   }catch(e){status("Import interrompu après "+count+" séance(s) : "+String(e.message||e).slice(0,150)+". Vérifie l'historique avant un nouvel essai.")}
   finally{state.busy=false;update()}
 }
 function updateRow(el){
   var i=Number(el.dataset.index),r=state.rows[i],field=el.dataset.excelEdit;if(!r)return;
   if(el.hasAttribute("data-excel-select")){r.selected=el.checked;update();return}
   if(!field)return;
   var v=el.value;
   if(["minutes","rpe","plannedRpe"].includes(field))r[field]=v===""?null:Number(v);
   else r[field]=v.slice(0,field==="title"?120:80);
   // Preserve edited rows as individually reviewed; do not trust stale imported quality.
   r.quality=Math.min(1,Math.round((.4+.15*(r.minutes!=null)+.2*(r.rpe!=null)+.1*(!!r.discipline)+.1*(r.hrAvg!=null)+.05*(!!r.title))*100)/100);
 }
 function listen(){
   document.addEventListener("change",function(e){
     if(e.target.matches("[data-excel-file]")){loadFile(e.target.files&&e.target.files[0]);return}
     if(e.target.matches("[data-excel-target]")){state.target=e.target.value;return}
     if(e.target.matches("[data-excel-research]")){state.consent=!!e.target.checked;return}
     if(e.target.matches("[data-excel-done]")){var row=state.rows[Number(e.target.dataset.index)];if(row)row.completed=e.target.checked;return}
     if(e.target.matches("[data-excel-edit], [data-excel-select]"))updateRow(e.target);
   },true);
   document.addEventListener("click",function(e){
     var btn=e.target.closest("[data-excel-import],[data-excel-clear],[data-excel-revoke],[data-excel-complete-all],[data-excel-page]");
     if(!btn)return;e.preventDefault();e.stopPropagation();
     if(btn.hasAttribute("data-excel-page")){state.previewPage+=btn.dataset.excelPage==="next"?1:-1;update();return;}
     if(btn.hasAttribute("data-excel-complete-all")){state.rows.filter(x=>x.selected).forEach(x=>x.completed=true);update();status("Séances sélectionnées marquées comme réalisées : vérifie le fichier avant de confirmer.");}
     if(btn.hasAttribute("data-excel-import"))save();
     if(btn.hasAttribute("data-excel-revoke"))revoke();
     if(btn.hasAttribute("data-excel-clear")){state.rows=[];state.warnings=[];state.fileName="";state.detectedMultiple=false;state.consent=false;update();status("Import annulé : aucune ligne n’a été enregistrée.")}
   },true);
 }
 if(typeof document!=="undefined")listen();
 root.AthlysTrainingImport={card:renderCard,clear:function(){state.rows=[];state.consent=false;state.fileName=""}};
})(typeof window!=="undefined"?window:globalThis);