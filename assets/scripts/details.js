"use strict";window.renderArchiveDetails=function({archive:G,main:h,h:l,list:p,defined:u,local:S,href:U,link:g,notice:lt,img:w,sheetFor:ot,spriteData:dt,sceneLink:mt,isRecruitable:v,titleOf:ut,genderLabel:pt,itemIndex:F,skillIndex:J,personIndex:z,sceneIndex:D,enemyIndex:R,actors:C,people:B,genderIcon:Q,skillPower:V,itemUseLabel:$t,itemCategory:gt}){const ft=["名稱","編號","動畫型態","影響旗標","學得特技總數","人物說明","可裝備者","初期武器","初期防具","初期飾物","說明","姓別","防禦相性","姓別相性","性別相性"],bt=new Map(B.map(t=>[t.name,t])),X=new Map(p(G.items).map(t=>[t.name,t]));window.addEventListener("resize",()=>{h.querySelector(".animation-viewer")?.dispatchEvent(new Event("fit-viewer"))});const ht=new Intl.NumberFormat("zh-TW"),j=t=>ht.format(Number(t)||0);function vt(t){const n=C.get(String(t));return n?R.has(String(t))?g("enemies",t,n.name,"chip"):v(z.get(String(n.person)))?g("characters",n.person,n.name,"chip"):`<span class="tag">${l(n.name)}</span>`:""}function K(t,n,e){return p(n).map(i=>{const s=e.get(String(i));return s?g(t,i,ut(s),"chip"):""}).join(" ")}function Y(t,n=[]){const e={...t.fields};!u(e.性別)&&u(e.姓別)&&(e.性別=e.姓別);const i=[...ft,...n],s=Object.entries(e).filter(([r,a])=>!i.includes(r)&&u(a));return s.length?`<dl class="attributes">${s.map(([r,a])=>{const o=Array.isArray(a)?a.join("、"):String(a);return`<div class="attribute${o.includes(`
`)||o.length>50?" attribute-wide":""}"><dt><span class="record-label">${l(r)}</span></dt><dd>${r==="性別"?pt(o):l(o)}</dd></div>`}).join("")}</dl>`:""}function L(t,n,e=!0){return n.length?`<table class="sheet">${e?`<thead><tr>${t.map(s=>`<th scope="col">${l(s)}</th>`).join("")}</tr></thead>`:`<caption class="visually-hidden">${t.map(l).join("、")}</caption><colgroup><col class="sheet-label"><col></colgroup>`}
      <tbody>${n.map(s=>`<tr>${s.map(r=>`<td>${r}</td>`).join("")}</tr>`).join("")}</tbody></table>`:""}function Z(t,n){if(!S(t))return"";const e=w(t,n,'loading="lazy" decoding="async"');return`<figure><div class="media-frame">${ot(dt.images?.[t])?e:`<a href="${l(t)}" target="_blank" rel="noopener" aria-label="${l(`開啟原圖 ${n}`)}">${e}</a>`}</div></figure>`}function k(t){const n=F.get(String(t))||X.get(t);return n?g("items",n.id,n.name):l(t)}function N(t,n){const e=p(n).filter(a=>S(a.image));if(!e.length)return"";const i=new Map;for(const a of e)i.set(a.label,(i.get(a.label)||0)+1);const s=e.length>1?`<nav class="motion-links" aria-label="選擇${l(t)}">${e.map((a,o)=>{const c=i.get(a.label)>1,m=c&&a.group.split("・").at(-1),d=c?`${a.label}（${m==="招式"?"特技":m}）`:a.label;return`<a href="${l(a.image)}" data-action="${o}"${o===0?' aria-current="true"':""}>${l(d)}</a>`}).join("")}</nav>`:"",r=[["1","1×"],["2","2×"],["3","3×"],["fit","適合寬度"],["window","適合視窗"]];return`<section class="record-motion animation-viewer">
      <header class="record-motion-heading"><h2>${l(t)}</h2>
        <label class="animation-scale"><span class="visually-hidden">動畫倍率</span><select data-scale>${r.map(([a,o])=>`<option value="${a}"${a==="2"?" selected":""}>${o}</option>`).join("")}</select></label>
      </header>
      ${s}
      <div class="battle-stage" tabindex="0" aria-label="戰鬥動畫">${w(e[0].image,e[0].label,'width="320" height="200"',!1)}</div>
    </section>`}function q(t){const n=p(t).filter(c=>S(c.image)),e=h.querySelector(".animation-viewer");if(!e)return;const i=e.querySelector("[data-scale]"),s=e.querySelector(".battle-stage"),r=s.querySelector("img");let a=e.querySelector("[data-action][aria-current]");function o(){const c=i.value;let d=c==="fit"||c==="window"?e.clientWidth:320*Number(c);if(c==="window"){const b=s.getBoundingClientRect().top-e.getBoundingClientRect().top;d=Math.min(d,Math.max(1,window.innerHeight-b-16)*320/200)}s.style.setProperty("--battle-width",`${d}px`),s.classList.toggle("battle-stage--zoomed",c==="2"||c==="3"),s.scrollLeft=(s.scrollWidth-s.clientWidth)/2,s.scrollTop=(s.scrollHeight-s.clientHeight)/2}e.addEventListener("click",c=>{const m=c.target.closest("[data-action]");if(!m||c.button!==0||c.ctrlKey||c.metaKey||c.shiftKey||c.altKey||(c.preventDefault(),a===m))return;a?.removeAttribute("aria-current"),a=m,m.setAttribute("aria-current","true");const d=n[Number(m.dataset.action)];r.src=d.image,r.alt=d.label}),i.addEventListener("change",o),e.addEventListener("fit-viewer",o),o()}function St(t,n){const e=t.kind==="初始裝備"&&n&&(t.person===n.id||t.character===n.name),i=D.get(String(t.scene)),s=p(t.position),r=i?s.length===2?`<a href="${U("maps",i.id)}&amp;x=${Number(s[0])}&amp;y=${Number(s[1])}">${l(i.name)}</a>`:mt(i.id):l(t.location||G.locations?.[t.scene]||""),a=K("maps",t.scenes,D),o=t.actor??t.enemy??t.person,c=z.get(String(o))||bt.get(t.character),m=e?"":c?v(c)?g("characters",c.id,c.name):l(c.name):u(o)&&C.has(String(o))?vt(o):l(t.character||""),d=[t.label,t.note,t.condition].filter(u).map(l);return u(t.price)&&d.push(`${j(t.price)} ${t.currency==="點數"?"點":"元"}`),t.slot&&!e&&d.push(l(t.slot)),u(t.spirit)&&d.push(`基礎精神力 ≥ ${j(t.spirit)}`),u(t.rate)&&d.push(`掉落率 ${l(t.rate)}%`),u(t.count)&&t.count>1&&d.push(`${j(t.count)} 個`),u(t.required)&&d.push(`需 ${k(t.required)}`),`<span class="equipment-source"><b class="source-tag" data-kind="${l(t.kind)}">${l(t.kind)}</b> ${r}${t.container?` ${l(t.container)}`:""} ${m}
      ${d.length?`<small>${d.join(" · ")}</small>`:""}${a}</span>`}function H(t,n){return p(t).map(e=>St(e,n)).join("")}function yt(t){const n=Object.entries(t.equipment||{});return n.length?f("可裝備物品",'<div class="equipment-columns">'+n.map(([e,i])=>{const s=p(i).map(r=>{const a=typeof r=="object"?r.id??r.item:r,o=F.get(String(a))||X.get(a);if(!o)return null;const m=String(t.initialEquipment?.[e])===String(o.id)?'<span class="source-tag" data-kind="初始裝備">初始裝備</span>':H(o.sources,t)||lt("遊戲資料未記載取得來源。");return[k(o.id),m]}).filter(Boolean);return s.length?`<section class="equipment-slot"><h3>${l(e)}</h3>${L(["裝備","取得方式"],s,!1)}</section>`:""}).join("")+"</div>"):""}const x=[["MHP","HP"],["MTP","TP"],["攻擊力","攻擊"],["防禦力","防禦"],["精神力","精神"],["速度","速度"],["運氣","運氣"],["得到經驗","經驗"]],wt=[["買值","價格"],["使用時機","使用時機"],["使用屬性","屬性"],["威力","威力"],["命中率","命中率"],["是否消失","使用後消耗"]],jt=[["攻擊力","攻擊"],["防禦力","防禦"],["精神力","精神"],["速度","速度"],["運氣","運氣"],["必殺率","普攻暴擊"]],I=[["必殺技屬性","屬性"],["威力","威力"],["消耗TP","消耗 TP"],["命中率","命中率"]],tt=["打擊","斬擊","突進","亂舞","能量"],nt=["出血","麻痺","震驚","混亂","吸血","輔助"];function A(t,{subtitle:n="",visual:e="",gender:i=""}={}){return`<header class="record-heading">
      ${e}<h1>${l(t)}</h1>
      ${i?`<span class="record-gender">${Q(i)}<span>${l(i)}</span></span>`:""}
      ${n?`<p class="record-identity">${l(n)}</p>`:""}</header>`}function M(t,n){return`<a class="paper-return" href="${U(t)}" aria-label="返回${l(n)}"><span aria-hidden="true">↶</span><span class="paper-return-label">${l(n)}</span></a>`}function f(t,n,e=""){return n?`<section class="record-section ${e}"><h2>${l(t)}</h2>${n}</section>`:""}function et(t,n,e=""){return n?`<div class="record-line${e?` ${e}`:""}"><dt><span class="record-label">${l(t)}</span></dt><dd>${n}</dd></div>`:""}function _(t,n){const e=`<div class="record-summary">${n}</div>`;return t?`<div class="record-profile"><div class="record-portrait">${t}</div>${e}</div>`:e}function it(t){const n=t?.replace(/_+/g," ").trim();return n?`<p class="record-note">${l(n)}</p>`:""}function P(t,n,e=""){return`<div class="stat-chip${e?` stat-chip-${e}`:""}"><dt><span class="record-label">${l(t)}</span></dt><dd>${n}</dd></div>`}function y(t,n){const e=n.filter(([,i])=>u(i)&&i!=="無");return e.length?`<section class="record-stats">${t?`<h2>${l(t)}</h2>`:""}
      <dl class="stat-strip">${e.map(([i,s,r])=>P(i,l(s),r===2?"double":i==="特效"||String(s).length>24?"wide":"")).join("")}</dl></section>`:""}function T(t){return t==="無"?"—":!u(t)||t==="—"||String(t).endsWith("%")?t:`${t}%`}function O(t,n){return n.map(([e,i])=>{const s=t.fields?.[e];return e==="買值"?[i,Number(s)>0?`${j(s)} 元`:""]:e==="命中率"?[i,T(s)]:[i,s]})}function Lt(t){const n=t.fields||{},e=O(t,jt).filter(([,r])=>Number(r)).map(([r,a])=>{const o=Number(a)>0?`+${a}`:a;return[r,r==="普攻暴擊"?T(o):o]}),i=O(t,wt).map(([r,a])=>[r,r==="屬性"&&(u(a)||n.裝備種類==="無")?$t(a):a]).filter(([r,a])=>r!=="威力"||Number(a)),s=[["使用","使用特效"],["裝備","攻擊附帶"],["裝備效果","裝備效果"]].map(([r,a])=>[a,p(t.effects).filter(o=>o.kind===r).map(o=>u(o.rate)?`${o.name}（基礎 ${o.rate}%）`:o.name).join("、"),2]);return y("能力與用途",[...e,...i,["目標",t.targetLabel],...s])}function E(t,n=!1){const e=t.affinities||{},i=t.genderAffinity||{};if(n&&[...Object.values(e),...Object.values(i)].filter(u).every(c=>Number(String(c).replace(/%$/,""))===100))return"";const s=Object.keys(e),r=[...nt,...s.filter(c=>!tt.includes(c)&&!nt.includes(c))],o=[["戰鬥相性",tt.map(c=>[c,e[c]])],["狀態相性",r.map(c=>[c,e[c]])],["性別相性",Object.entries(i)]].map(([c,m])=>{const d=m.filter(([,$])=>u($)),b=c==="性別相性";return d.length?`<section class="affinity-group${b?" affinity-group--gender":""}" aria-label="${l(c)}"><dl class="affinity-grid">
        ${d.map(([$,W])=>{const ct=Number(String(W).replace(/%$/,""));return`<div class="affinity-cell" data-level="${ct>100?"high":ct<100?"low":"neutral"}"><dt>${b?Q($):""}<span class="record-label">${l($)}</span></dt>
            <dd>${l(String(W).endsWith("%")?W:`${W}%`)}</dd></div>`}).join("")}
      </dl></section>`:""}).join("");return f("相性",o&&`<div class="affinity-groups">${o}</div>`,"record-affinities")}function kt(t,n){return u(t)&&u(n)?t===n?`+${t}`:`+${t}～${n}`:"—"}function Nt(t){return!t||!p(t.stats).length?"":f("升級成長",y("",t.stats.map(n=>[n.name,kt(n.minimum,n.maximum)])))}function qt(t){return K("maps",[...new Set([...p(t.scenes),...p(t.battles)])],D)}function st(t){const n=T(t?.fields?.使用機率),e=K("skills",t?.skills,J),i=u(n)?P("使用特技",l(n)):"",s=e.trim()?P("特技",e,"fill"):"";return i||s?`<div class="actor-skill-stats"><dl class="stat-strip">${i}${s}</dl></div>`:""}function Ht(t){const{必殺率:n,打擊屬性:e,打擊特效:i,出現率:s,...r}=t.fields||{},a={普攻屬性:e,普攻暴擊:T(n),普攻特效:u(i)&&i!=="無"&&u(s)?`${i} (${s}%)`:i,...r},c={fields:Object.fromEntries(Object.entries(a).map(([m,d])=>[m,d==="無"?"—":d]))};return y("戰鬥能力",O(c,x))+Y(c,[...x.map(([m])=>m),"性別","特攻數量","使用機率","得到物品","得到率"])+st(t)}function at(t,n=!0,e=""){if(!t)return"";const i=F.get(String(t.drop)),s=t.fields?.得到率,r=n?qt(t).trim():"",a=et("掉落物",i&&Number(s)>0?`${k(i.id)} · ${l(s)}%`:"")+(r?P("出現地點",r,"fill"):"")+e;return a?`<dl class="record-lines${r?" stat-strip":""}">${a}</dl>`:""}function rt(t,n,e){const i=p(t?.portraits).filter(S),r=(i.length?i:[n].filter(S)).map(a=>`<div class="portrait-study">${w(a,e,'loading="lazy" decoding="async"')}</div>`).join("");return f("頭像",r&&`<div class="portrait-stack">${r}</div>`)}const At={PLAR01:`　　姓名→高天翔
　　性別→雖然留長髮，但絕對是男生！
　　年齡→十七歲，熱血又好管閒事的年紀高中二年級
　　身高→一七三公分，嗯...似乎還有機會再長高一點。
　　體重→五十八公斤，多點運動果然可以有標準的體重。
　　興趣→打架...呃，不對，是鍛鍊手腳及反應的靈活度。
　　討厭→被他人威脅。(本少爺脾氣不太好...)
　　食物→經濟狀況不太好，所以沒有挑食的機會。

　　個性坦率正直，但是缺乏耐心，對於學業的腦筋也不太靈光，
　　因此上課時間打瞌睡根本是家常便飯，連老師也拿他沒轍。

　　從小就受到老爸嚴格的武術訓練，是個愛好武術的熱血高中生
　　，同時也是「無想亂鬥流」的繼承人。而這次在父親的安排下
　　轉學到著名的綠原高校，原先只是為了調查一件人口失蹤案，
　　不料卻誤撞的發現這所豪華的校園原來竟是........`,PLAR02:`　　姓名→白芸雁
　　年齡→十七歲，少女煩惱最多的年紀。
　　身高→一六四公分。
　　體重→四十八公斤。嗯，頭好壯壯。
　　興趣→結交新朋友。
　　討厭→也是被他人威脅。(本姑娘脾氣不是頂好，少來惹我...)
　　食物→都是管家阿福決定，營養優先。

　　傳說「武神流」的繼 承人，亦是白氏財團的少當主家。然而她雖
　　然身為武神流血統之賜，卻非常獨立自主，且絲毫不會驕氣凌人。

　　拜武神流血統之賜，從小就身貝「絕力」，這不但是這位正值青春
　　期少女的最大煩惱，更是男孩們不敢接近她的原因。

　　但就在她第一天轉學到綠原高中之時，卻因她「龐大」的交通工具
　　而「撞」見了同是轉學生的高天翔。這個沒啥神經的小子毫不介意
　　她的與眾不同，終於使得她不由得.........`,PLAR06:`　　姓名→艾琳‧羅曼諾夫
　　性別→正值青春的十八歲。
　　身高→一六八公分，五公分是浮空的。
　　體重→四十七公斤，蕃茄汁顯然比鮮血有營養....
　　興趣→玩...哦！是練魔法。
　　討厭→日本的納豆。
　　食物→一般的食物都可以接受，但吃到敏感的食物還是想昏倒...

　　這名來自羅馬尼亞，扛扮異特的金髮外國留學生，其實是三百年
　　前受到詛咒的吸血鬼一族的後裔。由於年代久遠，詛咒的力量到
　　了艾琳這代已經逐漸薄弱.....

　　除了擁有比其他人稍強的超自然力量以外，只要喝喝蕃茄汁就可
　　以取代吸取鮮血的「毒癮」！當然一般對付吸血鬼的道具：如十
　　字架、大蒜等，對艾琳也不足以造成致命的傷害。由於想要召喚
　　出英俊的祖先德拉丘拉伯爵，因此成立了綠原高校超自然研究社
　　嗯，當然是社長。`,PLAR04:`　　姓名→辛格
　　性別→雖然身份是謎，不過絕對是男性不會錯！
　　身高→一八九公分，不過令人害怕的應該不只身高而已。
　　體重→沒有人知道，不過就他坐斷過十七張椅子的紀錄看
　　來，應該不會太輕才是......
　　興趣→國文與軍事，除此之外沒聽他說過其他的話題。
　　討厭→藐視國文課而打瞌睡的傢伙！絕對嚴懲！
　　食物→然和一般人無異，但傳聞有人看到他喝過高級機油
　　及潤滑油............

　　這名現役.....呃，是綠原高校的國文老師。年齡不明，出身
　　不詳， 所有過去經歷完全都是個不解之謎，只知道辛格是
　　個酷愛軍事與..........國文！？的超魁梧男子。

　　個性沉默寡言，但授課時極為嚴格，並且絕對禁止學生上
　　課時打瞌睡。據說他對付打瞌睡的學生所擲出的手榴彈《
　　不提倡暴力致學，所以是拔除引信的空殼》威力驚人，甚
　　至比子彈還準。`,PLAR03:`　　姓名→沈麗
　　性別→這麼勸人的外貌，相信不會是人妖.....
　　年齡→二十五歲，也許是二十六歲，反正女人的年齡一血是祕密....
　　身高→一七二公分，沒錯！就是那雙令人又愛又恨的修長美腿所致。
　　體重→五十二公斤，本人是嫌略胖了點，不過有點肉感的身材觸感才好..
　　興趣→以前是熱愛格鬥技，不過為了找回自己女人應有的魅力，現熱中
　　醫術。
　　討厭→被太多仰慕者騷擾。
　　食物→喜歡精緻高級的美食料理。

　　綠原高中出名的美女保健室老師，同時也是心理輔導教師，由於年
　　輕貌美，穿著打扮時髦摩登，又對學生非常愛護照顧，因此在男學
　　生中擁有極高的人氣~

　　但這位纖細窈窕的美麗人子，卻在來到綠原高校之前，是個國際摔
　　跤大賽中極為厲害的選手。雖然她在大賽後即莫名宣佈退休，但她
　　靈敏快捷的身手卻絲毫沒有荒廢退步，尤其是腿部的攻擊技最為驚
　　人不論是速度或勁道都令人難以招架。`,PLAR05:`　　姓名→管萍香
　　性別→百分百的有魅力少女！
　　年齡→嫩的令人想要咬一口的十八歲...呼哈~
　　身高→高佻迷人的一六六公分。
　　體重→四十五公斤，輕盈窈窕的比例。
　　興趣→玩鞭子類的物品...不過這算潛在嗜好。
　　討厭→沒聽過。可能只有偶爾拿來當口頭禪：討厭啦~
　　食物→優等生是不挑食的好模範，和窮到不挑食是兩回事。

　　綠原高校學生會的女會長，是個容秀麗、能力超卓，品學兼
　　優的夢幻優等生。舉手投足間，都散發出高貴迷人的風采，
　　因此頗受許多學妹的「愛戴」。

　　但傳聞這位聰慧優秀的女學生，卻有 某種怪異的能力─那是
　　在她接觸到鞭類的物品時，會一反常態的發揮出驚人的鬥氣
　　與攻擊力，個性與表現更是與平時判若兩人。 這種雙重個性
　　，連她自己都沒有辦法控制。`};function Mt(t){const n=C.get(String(t.combat??t.enemy)),e=t.image||t.portrait,i=p(p(t.actions).length?t.actions:n?.actions),s=Object.entries(t.initialEquipment||{}).map(([b,$])=>[l(b),k($)]),r=p(t.learnedSkills).flatMap(b=>{const $=J.get(String(b.id));return $?[[g("skills",$.id,$.name),l($.fields?.必殺技屬性||"—"),l(V($.fields?.威力)),l($.targetLabel||"—"),H(b.sources)]]:[]}),a=n?.fields?.性別||t.fields?.性別||t.fields?.姓別||"",o=At[t.id]||t.description||t.fields?.人物說明,c=o?`<div class="person-introduction"><p class="record-note">${l(o)}</p></div>`:"",m=Nt(t.growth)+f("初始裝備",L(["類別","裝備"],s,!1)),d=R.has(String(t.enemy));h.innerHTML=`<article class="record-shell record-shell--person binder-paper">${M("characters","主要角色")}
      ${A(t.name,{gender:a})}
      <div class="person-overview"><div class="record-summary">${c}${m}</div>
        ${w(`assets/images/party/${encodeURIComponent(t.id)}.png`,`${t.name}全身圖`,'class="person-art" loading="eager"')}
      </div>
      ${f("特技習得",`<div class="learning-scroll">${L(["特技","屬性","威力","目標","習得方式"],r)}</div>`,"learning-table")}
      ${yt(t)}
      ${d?f("戰鬥資料",g("enemies",t.enemy,"查看敵人資料")):`
        ${E(n||t,!0)}
        ${r.length?"":st(n)}
        ${at(n,!1)}`}
      ${rt(t,e,t.name)}
      ${N("戰鬥動作",i)}
    </article>`,q(i)}function Pt(t){const n=z.get(String(t.person)),e=t.fields?.性別||t.fields?.姓別,i=t.portrait||t.image||t.sprite,s=N("戰鬥動作",t.actions),r=v(n)?et("人物資料",g("characters",n.id,n.name)):"";h.innerHTML=`<article class="record-shell record-shell--enemy binder-paper">
      ${M("enemies","敵人")}
      ${A(t.name,{gender:e})}
      ${_(i&&!s?Z(i,t.name):"",Ht(t)+at(t,!v(n),r))}
      ${E(t)}
      ${rt(n,t.portrait,t.name)}
      ${s}
    </article>`,q(t.actions)}function Tt(t){const n=gt(t),e=n==="劇情",i=e?[]:B.filter(d=>v(d)&&Object.values(d.equipment||{}).some(b=>p(b).some($=>String($?.id??$?.item??$)===String(t.id)))),s=t.image?`<div class="item-icon">${Z(t.image,t.name)}</div>`:"",r=t.fields?.裝備種類,a=String(t.fields?.說明||"").replace(/(\p{Script=Han})\n(?=\p{Script=Han})/gu,"$1"),o=e?y("能力與用途",[["類別",n]]):Lt(t),c=e?[]:t.actions,m=o+`<div>
      ${f("取得方式",H(t.sources)||"<p>未記載取得來源。</p>")}
      ${f("可裝備者",i.map(d=>g("characters",d.id,d.name,"chip")).join(" "))}
    </div>`;h.innerHTML=`<article class="record-shell record-shell--item binder-paper">
      ${M("items","道具")}
      ${A(t.name,{subtitle:r==="無"?"":r,visual:s})}
      ${it(a)}
      ${_("",m)}
      ${e?"":E(t)}
      ${N("使用動畫",c)}
    </article>`,q(c)}function Ot(t){const n=[...R.values()].filter(m=>p(m.skills).some(d=>String(d)===String(t.id))),e=B.filter(v).flatMap(m=>p(m.learnedSkills).filter(d=>String(d.id)===String(t.id)).map(d=>({person:m,sources:d.sources}))),s=String(t.fields?.說明||"").replace(/^屬性\s*[:：][^\n]*(?:\n|$)/,""),r=f("習得方式",L(["人物","習得方式"],e.map(({person:m,sources:d})=>[g("characters",m.id,m.name),H(d)]),!1),"skill-learning"),a=f("使用此特技的敵人",n.length?`<div class="skill-enemies">${n.map(m=>g("enemies",m.id,m.name)).join(" ")}</div>`:""),o=y("特技效果",[...O(t,I).map(([m,d])=>[m,m==="威力"?V(d):d]),["目標",t.targetLabel]])+Y(t,[...I.map(([m])=>m),"敵我","範圍"])+E(t)+r+a,c=N("特技動畫",t.actions);h.innerHTML=`<article class="record-shell binder-paper">
      ${M("skills","特技")}
      ${A(t.name)}
      ${it(s)}
      ${_("",o)}
      ${c}
    </article>`,q(t.actions)}return{characters:Mt,enemies:Pt,items:Tt,skills:Ot}};