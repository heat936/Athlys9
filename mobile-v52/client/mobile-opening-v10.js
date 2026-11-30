/* Athlys V10: official opening plays while startup runs concurrently. */
(function(){
"use strict";
var intro=document.getElementById("athlys-opening-v10");
var video=intro&&intro.querySelector(".opening-film");
var sound=intro&&intro.querySelector(".opening-sound");
var booted=false,ended=false;
var skip=false;
try { var nav=performance.getEntriesByType('navigation')[0]; skip=(nav&&nav.type==='reload')||sessionStorage.getItem('athlys-skip-opening-once')==='1'; sessionStorage.removeItem('athlys-skip-opening-once'); } catch(_) {}
var reduced=!!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches);
var nativeApp=!!(window.Capacitor&&typeof window.Capacitor.isNativePlatform==="function"&&window.Capacitor.isNativePlatform());
function hideNative(){
 try{if(window.athlysSplashScreen&&typeof window.athlysSplashScreen.hide==="function")
 Promise.resolve(window.athlysSplashScreen.hide({fadeOutDuration:100})).catch(function(){});
 }catch(e){console.warn("Athlys splash",e)}
}
function bootApp(){
 if(booted)return;booted=true;
 var script=document.createElement("script");
 script.src="/app.js?v=52";script.async=false;
 script.onerror=function(){
  var loader=document.getElementById("athlys-auth-loader");
  if(loader){loader.classList.remove("is-visible");loader.setAttribute("aria-hidden","true")}
  var panel=document.createElement("main");
  panel.setAttribute("role","alert");panel.style.cssText="padding:32px 24px;background:#13213c;color:#fff;min-height:100dvh";
  panel.textContent="Impossible de démarrer Athlys. Vérifiez votre connexion et relancez l’application.";
  document.body.appendChild(panel);
 };
 document.body.appendChild(script);
}
// Defer vendor scripts have completed when DOMContentLoaded fires; never wait for the film.
// As a fallback, the app attempts startup even if a remote deferred asset stalls.
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bootApp,{once:true});
else bootApp();
window.setTimeout(bootApp,3000);
function finishIntro(){
 if(ended)return;ended=true;
 document.documentElement.classList.remove("athlys-opening-v10-active");
 if(intro){
  if(intro.parentNode)intro.parentNode.removeChild(intro);
 }
 if(video){try{video.pause();video.removeAttribute("src");video.load()}catch(e){}}
}
if(!intro){return}
window.requestAnimationFrame(function(){window.requestAnimationFrame(hideNative)});
if(reduced||skip){finishIntro();return}
window.setTimeout(finishIntro,3500);
if(video){
 if(nativeApp)video.src="/assets/athlys-v10-trajectoire.mp4";
 video.muted=!nativeApp;
 video.addEventListener("ended",finishIntro,{once:true});
 video.addEventListener("error",finishIntro,{once:true});
 if(sound)sound.addEventListener("click",function(){
  video.muted=false;
  sound.classList.remove("is-visible");
 });
 function playing(){video.classList.add("is-playing");if(sound&&video.muted)sound.classList.add("is-visible")}
 try{
  video.muted=true;
  var playAttempt=video.play();
  if(playAttempt&&typeof playAttempt.then==="function")playAttempt.then(playing).catch(finishIntro);
 }catch(e){console.warn("Athlys brand animation",e)}
}
})();
