(()=>{"use strict";let m,$=!1;const b=".music-track",P=s=>{const n=Math.floor(s);return`${Math.floor(n/60)}:${String(n%60).padStart(2,"0")}`};window.mountSchoolMusic=s=>{if($){m?.markCurrent();return}$=!0,s.addEventListener("click",n=>{const l=n.target.closest(b);!l||n.defaultPrevented||n.button!==0||n.ctrlKey||n.metaKey||n.shiftKey||n.altKey||(n.preventDefault(),m??=U(s,[...s.querySelectorAll(b)]),m.select(l.href))})},window.suspendSchoolMusic=s=>m?.suspend(s);function U(s,n){const l=n.map(e=>({url:e.href,title:e.querySelector("strong").textContent})),o=document.createElement("aside");o.className="music-player",o.setAttribute("aria-label","樂譜播放器"),o.innerHTML=`
      <header class="music-player-heading">
        <strong data-title aria-live="polite"></strong>
        <button type="button" class="close-button" data-close aria-label="關閉播放器" title="關閉播放器">✕</button>
      </header>
      <div class="music-progress">
        <span data-elapsed>0:00</span>
        <input type="range" data-seek aria-label="播放進度" min="0" max="0" step="0.1" disabled>
        <span data-duration>--:--</span>
      </div>
      <div class="music-controls">
        <div class="music-transport">
          <button type="button" class="player-icon" data-previous aria-label="上一首" title="上一首"></button>
          <button type="button" class="player-icon" data-toggle aria-label="播放" title="播放"></button>
          <button type="button" class="player-icon" data-stop aria-label="停止" title="停止"></button>
          <button type="button" class="player-icon" data-next aria-label="下一首" title="下一首"></button>
        </div>
        <select data-mode aria-label="播放模式">
          <option value="loop">清單循環</option>
          <option value="single">單曲播放</option>
          <option value="shuffle">隨機播放</option>
        </select>
        <div class="music-volume">
          <button type="button" class="player-icon speaker-icon" data-mute aria-label="樂譜聲音" aria-pressed="true" title="靜音"></button>
          <input type="range" data-volume aria-label="音量" min="0" max="1" step="0.01" value="1">
        </div>
      </div>
      <p class="music-error" role="status" hidden></p>
      <audio preload="metadata"></audio>`;const r=e=>o.querySelector(`[data-${e}]`),t=o.querySelector("audio"),I=o.querySelector('[role="status"]'),k=r("previous"),d=r("toggle"),u=r("seek"),v=r("mode"),E=r("mute"),c=r("volume"),K=`school-music-volume:${new URL(document.baseURI).pathname}`,y=window.schoolMusicSound;let i=-1,p=0,f=[],L=0,A=!1,N=!1;t.volume=.5,c.hidden=t.volume!==.5;try{c.value=localStorage.getItem(K)??"1"}catch{}t.volume=c.valueAsNumber;function x(){for(const e of s.querySelectorAll(b))e.href===l[i]?.url?e.setAttribute("aria-current","true"):e.removeAttribute("aria-current")}function h(e=""){I.textContent=e,I.hidden=!e}function g(){const e=Number.isFinite(t.duration)&&t.duration>0;u.disabled=!e,u.max=e?t.duration:0,u.value=e?t.currentTime:0;const a=P(t.currentTime),S=e?P(t.duration):"--:--";r("elapsed").textContent=a,r("duration").textContent=S,e?u.setAttribute("aria-valuetext",`${a}／${S}`):u.removeAttribute("aria-valuetext")}function z(){const e=!t.paused&&!t.ended;d.toggleAttribute("data-playing",e),d.title=e?"暫停":"播放",d.setAttribute("aria-label",d.title)}async function w(){const e=++p;h(),t.error&&t.load();try{await t.play()}catch(a){e===p&&a.name!=="AbortError"&&h("無法播放，請重試。")}}function M(e){if(e!==i){i=e;const a=l[e];t.src=a.url,r("title").textContent=a.title,x(),g()}o.hidden=!1,w()}function T(){f=[i],L=0,k.disabled=v.value==="shuffle"}function q(e){if(v.value!=="shuffle"){M((i+e+l.length)%l.length);return}const a=L+e;if(!(a<0)){if(a===f.length){const S=Math.floor(a/l.length)*l.length,D=new Set(f.slice(S)),F=l.map((C,O)=>O).filter(C=>C!==i&&!D.has(C));f.push(F[Math.floor(Math.random()*F.length)]??i)}L=a,k.disabled=a===0,M(f[a])}}function R(){++p,t.pause(),t.readyState&&(t.currentTime=0),g(),h()}k.addEventListener("click",()=>q(-1)),r("next").addEventListener("click",()=>q(1)),r("stop").addEventListener("click",R),r("close").addEventListener("click",()=>{const e=s.querySelector(`${b}[aria-current]`)??s;R(),i=-1,t.removeAttribute("src"),t.load(),o.hidden=!0,document.body.style.removeProperty("--music-player-space"),x(),e.focus({preventScroll:!0})}),d.addEventListener("click",()=>{t.paused||t.ended?w():(++p,t.pause())}),v.addEventListener("change",T),u.addEventListener("input",()=>{t.currentTime=u.valueAsNumber,g()});function H(){t.muted=!y.enabled,E.setAttribute("aria-pressed",String(!t.muted)),E.title=t.muted?"解除靜音":"靜音"}H(),y.listen(H),E.addEventListener("click",()=>y.setEnabled(!y.enabled)),c.addEventListener("input",()=>{t.volume=c.valueAsNumber;try{localStorage.setItem(K,c.value)}catch{}});for(const e of["play","pause","ended","emptied"])t.addEventListener(e,z);for(const e of["loadedmetadata","durationchange","timeupdate","emptied"])t.addEventListener(e,g);return t.addEventListener("ended",()=>{i>=0&&v.value!=="single"&&q(1)}),t.addEventListener("error",()=>{i>=0&&h("無法播放，請重試。")}),o.hidden=!0,document.body.append(o),new ResizeObserver(()=>{if(o.offsetHeight){const e=parseFloat(getComputedStyle(o).bottom);document.body.style.setProperty("--music-player-space",`${o.offsetHeight+e+12}px`)}}).observe(o),{select(e){M(l.findIndex(a=>a.url===e)),T()},markCurrent:x,suspend(e){A!==e&&(A=e,A?(N=!t.paused,++p,t.pause()):N&&w())}}}})();