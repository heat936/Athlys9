/* Athlys XLSX reader — strictly local, no remote service, no macros or formulas.
 * Supports standard Office Open XML .xlsx, modern browsers with DecompressionStream. */
(function(root,factory) {
 "use strict";
 var api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 if(root)root.AthlysXlsxReader=api;
})(typeof window!=="undefined"?window:globalThis,function(){
 "use strict";
 var MAX_COMPRESSED=8*1024*1024,MAX_INFLATED=20*1024*1024;
 function fail(s){throw Error("Excel : "+s)}
 function u16(v,p){return v.getUint16(p,true)}
 function u32(v,p){return v.getUint32(p,true)}
 function zipEntries(bytes){
   var v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),end=-1;
   for(var i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(v,i)===0x06054b50){end=i;break}
   if(end<0)fail("archive XLSX invalide.");
   var count=u16(v,end+10),offset=u32(v,end+16),size=u32(v,end+12);
   if(count>350||offset===0xffffffff||size===0xffffffff||offset+size>bytes.length)fail("archive dépassant les limites.");
   var entries=new Map(),p=offset,decoder=new TextDecoder();
   for(var n=0;n<count;n++){
     if(p+46>bytes.length||u32(v,p)!==0x02014b50)fail("index ZIP invalide.");
     var method=u16(v,p+10),flags=u16(v,p+8),crc=u32(v,p+16),compressed=u32(v,p+20),uncompressed=u32(v,p+24),
         length=u16(v,p+28),extra=u16(v,p+30),comment=u16(v,p+32),local=u32(v,p+42);
     var name=decoder.decode(bytes.slice(p+46,p+46+length));
     p+=46+length+extra+comment;
     if(name.endsWith("/"))continue;
     if(entries.has(name)||/\\|(^|\/)\.\.(\/|$)/.test(name)||name.startsWith("/"))fail("nom de fichier interne non fiable.");
     if(flags&1||![0,8].includes(method)||compressed>MAX_COMPRESSED||uncompressed>MAX_INFLATED||local+30>bytes.length)fail("archive chiffrée, non prise en charge ou excessive.");
     if(u32(v,local)!==0x04034b50)fail("index ZIP endommagé.");
     var dataStart=local+30+u16(v,local+26)+u16(v,local+28);
     if(dataStart+compressed>bytes.length)fail("fichier XLSX tronqué.");
     entries.set(name,{method,crc,compressed,uncompressed,dataStart});
   }
   return entries;
 }
 var table=null;
 function crc32(bytes){
   if(!table){table=Array.from({length:256},(_,i)=>{var n=i;for(var j=0;j<8;j++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0})}
   var c=0xffffffff;for(var i=0;i<bytes.length;i++)c=table[(c^bytes[i])&255]^(c>>>8);return (c^0xffffffff)>>>0;
 }
 async function inflate(bytes,entry){
   var b=bytes.slice(entry.dataStart,entry.dataStart+entry.compressed),out;
   if(entry.method===0)out=b;
   else {
     if(typeof DecompressionStream!=="function")fail("décompression XLSX indisponible sur cet appareil. Utilise Chrome récent ou exporte en CSV.");
     var stream;
     try{stream=new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw"))}
     catch(e){fail("ce navigateur ne sait pas lire le format ZIP Office. Exporte le tableau en CSV.")}
     var reader=stream.getReader(),chunks=[],total=0;
     try{
       while(true){var r=await reader.read();if(r.done)break;total+=r.value.byteLength;
         if(total>MAX_INFLATED){await reader.cancel();fail("feuille décompressée trop volumineuse.")}
         chunks.push(r.value);
       }
     }finally{reader.releaseLock()}
     out=new Uint8Array(total);var offset=0;for(var chunk of chunks){out.set(chunk,offset);offset+=chunk.byteLength}
   }
   if(out.length!==entry.uncompressed||crc32(out)!==entry.crc)fail("fichier Office corrompu (taille/CRC).");
   return out;
 }
 function parseXml(text){
   if(/<!DOCTYPE|<!ENTITY/i.test(text))fail("déclaration XML externe interdite.");
   var parsed=new DOMParser().parseFromString(text,"application/xml");
   if(parsed.getElementsByTagName("parsererror").length)fail("XML mal formé.");
   return parsed;
 }
 function tags(n,local){return n.getElementsByTagNameNS("*",local)}
 function textOf(n,tag){var nodes=tags(n,tag);return nodes.length?nodes[0].textContent:""}
 function refColumn(ref){
   var name=(ref.match(/^[A-Z]+/i)||[])[0]||"";var col=0;
   for(var ch of name.toUpperCase())col=col*26+ch.charCodeAt(0)-64;
   return col-1;
 }
 function decodedCell(c,shared){
   if(tags(c,"f").length)return "";
   var t=c.getAttribute("t")||"";
   if(t==="inlineStr")return Array.from(tags(c,"t")).map(n=>n.textContent).join("");
   var value=textOf(c,"v");
   if(t==="s"){var i=+value;return Number.isSafeInteger(i)&&i>=0&&i<shared.length?shared[i]:""}
   if(t==="b")return value==="1";
   if(t==="e")return "";
   if(!value)return "";
   if(t==="str")return value;
   var n=Number(value);
   return Number.isFinite(n)?n:value;
 }
 function pathFromRel(target){
   if(!target||target.includes("://")||target.startsWith("//"))fail("lien externe bloqué.");
   var segments=(target.startsWith("/")?target.slice(1):"xl/"+target).split("/"),out=[];
   for(var s of segments){if(!s||s===".")continue;if(s===".."){if(!out.length)fail("chemin interdit.");out.pop()}else out.push(s)}
   return out.join("/");
 }
 async function read(file){
   if(!file||!/\.xlsx$/i.test(file.name||""))fail("seul le format .xlsx standard est accepté (ou CSV).");
   if(!file.size||file.size>MAX_COMPRESSED)fail("taille supérieure à 8 Mo ou fichier vide.");
   var bytes=new Uint8Array(await file.arrayBuffer()),entries=zipEntries(bytes),total=0,decoder=new TextDecoder();
   async function xmlAt(path,optional){
     var entry=entries.get(path);
     if(!entry){if(optional)return null;fail("élément absent : "+path)}
     total+=entry.uncompressed;if(total>MAX_INFLATED)fail("classeur trop volumineux après décompression.");
     return parseXml(decoder.decode(await inflate(bytes,entry)));
   }
   var book=await xmlAt("xl/workbook.xml"),rels=await xmlAt("xl/_rels/workbook.xml.rels");
   var dict=new Map();
   for(var rel of tags(rels,"Relationship"))dict.set(rel.getAttribute("Id"),rel.getAttribute("Target"));
   var sharedDoc=await xmlAt("xl/sharedStrings.xml",true),shared=[];
   if(sharedDoc){var sis=tags(sharedDoc,"si");if(sis.length>30000)fail("trop de cellules texte.");
     for(var si of sis)shared.push(Array.from(tags(si,"t")).map(n=>n.textContent).join(""));
   }
   var sheets=[],nodes=tags(book,"sheet");
   if(nodes.length>12)fail("12 feuilles maximum.");
   for(var n of nodes){
     var relId=n.getAttribute("r:id")||n.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","id");
     var target=dict.get(relId);if(!target)continue;
     var sheet=await xmlAt(pathFromRel(target)),rows=[],max=0;
     for(var row of tags(sheet,"row")){
       var index=Number(row.getAttribute("r"));
       if(!Number.isInteger(index)||index<=0)index=rows.length+1;
       if(index>3000)fail("plus de 3000 lignes dans une feuille.");
       var cells=[],cellCount=0;
       for(var c of tags(row,"c")){
         if(++cellCount>80)fail("plus de 80 colonnes dans une feuille.");
         var col=refColumn(c.getAttribute("r")||"");
         if(col<0||col>=80)continue;
         cells[col]=decodedCell(c,shared);
       }
       rows[index-1]=cells;max=Math.max(max,index);
     }
     if(max>0)sheets.push({name:(n.getAttribute("name")||"Feuille").slice(0,80),rows});
   }
   if(!sheets.length)fail("aucune feuille avec des données reconnue.");
   return sheets;
 }
 return {read};
});