const $=s=>document.querySelector(s), app=$('#app'), msg=t=>$('#msg').textContent=t||'';
const esc=v=>String(v).replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const when=d=>new Date(d).toLocaleString('ko-KR',{dateStyle:'medium',timeStyle:'short'});
const left=d=>{const m=Math.max(0,Math.floor((new Date(d)-Date.now())/6e4));return `${m/1440|0}일 ${(m/60|0)%24}시간 ${m%60}분`};
async function api(url,method='GET',body){
  const form=body instanceof FormData;
  let r;try{r=await fetch('/api/'+url,{method,body:form?body:body&&JSON.stringify(body),headers:body&&!form?{'Content-Type':'application/json'}:{}})}catch{throw Error('연결에 실패했습니다. 잠시 후 다시 시도해 주세요.')}
  const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.detail||'요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.');return d}
const run=f=>async e=>{e?.preventDefault();msg();const b=e?.submitter||e?.target;if(b)b.disabled=true;try{await f(e)}catch(x){msg(x.message)}finally{if(b)b.disabled=false}};
const on=(s,ev,f)=>{const el=$(s);if(el)el['on'+ev]=run(f)};
const go=h=>location.hash===h?route():location.hash=h;
const field=(label,attr)=>`<label>${label}<input ${attr} required></label>`;
const localMin=()=>new Date(Date.now()-new Date().getTimezoneOffset()*6e4+6e4).toISOString().slice(0,16);
const scoreForm=(list)=>`<form id="ev"><p class="sub">1 매우 낮음, 2 낮음, 3 보통, 4 높음, 5 매우 높음</p>${list.map(m=>`<label>${esc(m.nickname)}<select name="${m.id}" required><option value="">점수 선택</option>${[1,2,3,4,5].map(n=>`<option>${n}</option>`).join('')}</select></label>`).join('')}<p id="count">0/${list.length}명 입력</p><button class="main" disabled>평가 제출</button></form>`;
function bindScores(send){const f=$('#ev');if(!f)return;f.onchange=()=>{const s=[...f.querySelectorAll('select')],n=s.filter(x=>x.value).length;$('#count').textContent=`${n}/${s.length}명 입력`;f.querySelector('button').disabled=n<s.length};
  f.onsubmit=run(async()=>{if(!confirm('제출 후에는 수정할 수 없습니다. 제출할까요?'))return;await send(Object.fromEntries([...new FormData(f)].map(([k,v])=>[k,+v])))})}

async function home(){
  const mine=await api('mine').catch(()=>[]);
  app.innerHTML=`<h1>팀 프로젝트의 기여도를 함께 확인해요</h1><p>동료 평가와 모의 보상으로 참여 방식을 실험합니다. 실제 돈이나 기프티콘은 오가지 않습니다.</p>
  <a class="btn main" href="#create">프로젝트 생성</a><a class="btn" href="#join">프로젝트 참여</a><a class="btn" href="#demo">가상 프로젝트 체험</a>
  ${mine.length?'<section><h2>내 프로젝트</h2>'+mine.map(p=>`<a class="btn" href="#p/${p.code}">${esc(p.name)}</a>`).join('')+'</section>':''}
  <p class="sub">회원가입은 없습니다. 참여자는 이 브라우저의 쿠키로 구분하므로 쿠키를 지우면 다시 접근할 수 없습니다. 별명에는 실명을 쓰지 마세요.</p>`}
function entry(join){
  app.innerHTML=`<h1>프로젝트 ${join?'참여':'생성'}</h1><form id="f">${join?field('팀 고유번호','name="code" maxlength="8"'):field('프로젝트명','name="name" maxlength="50"')}${field('내 별명','name="nickname" maxlength="30"')}${join?'':field('종료 날짜와 시각',`type="datetime-local" name="end_at" min="${localMin()}"`)}<button class="main">${join?'참여하기':'생성하기'}</button></form><p class="sub">완료하면 프로젝트 현황 화면으로 이동합니다.</p>`;
  on('#f','submit',async()=>{const b=Object.fromEntries(new FormData($('#f')));if(!join)b.end_at=new Date(b.end_at).toISOString();const r=await api(join?'join':'projects','POST',b);await go('#p/'+r.code);msg(join?'참여했습니다.':'생성했습니다. 고유번호를 팀원에게 알려 주세요.')})}

async function project(code){
  const p=await api('projects/'+code), me=p.members.find(m=>m.id===p.me), url='projects/'+p.code;
  const label={active:'1. 프로젝트 진행 중',evaluating:'2. 기여도 평가 중',final:'3. 결과 확정',insufficient:'결과 확인 불가 (평가 부족)'}[p.phase];
  const todo={active:'예시 이미지를 등록하세요. 종료 시각이 되면 24시간 동안 평가가 열립니다.',evaluating:me.submitted?'제출을 마쳤습니다. 마감 후 결과가 공개됩니다.':'팀원을 평가하세요. 마감 후 결과가 공개됩니다.',final:'결과를 확인하고 설문에 참여해 주세요.',insufficient:'제출 인원이 부족하거나 평가받지 못한 팀원이 있어 결과를 만들지 않았습니다.'}[p.phase];
  let h=`<span class="tag">${label}</span><h1>${esc(p.name)}</h1><p>${todo}</p><p>고유번호 <b>${p.code}</b></p><button id="copy">고유번호 복사</button>
  <p>종료 ${when(p.end_at)}${p.phase==='active'?`<br>남은 시간 ${left(p.end_at)}`:p.phase==='evaluating'?`<br>평가 마감까지 ${left(p.eval_deadline)}`:''}</p>${p.prev_end_at?`<p><b>일정 변경:</b> ${when(p.prev_end_at)}에서 ${when(p.end_at)}(으)로 바뀌었습니다.</p>`:''}
  <section><h2>팀원 ${p.members.length}명, 평가 제출 ${p.members.filter(m=>m.submitted).length}명</h2><table>${p.members.map(m=>`<tr><td>${esc(m.nickname)}${m.id===p.me?' (나)':''}${m.role==='leader'?' · 팀장':''}</td><td>${m.image?'이미지 잠금':'미등록'}</td><td>${m.submitted?'평가 완료':'평가 전'}</td></tr>`).join('')}</table></section>`;
  if(p.phase==='active')h+=`<section><h2>예시 이미지</h2>${me.image?`<p>등록 완료. ${p.phase==='active'?'종료 시각까지 잠겨 있으며 본인도 볼 수 없습니다.':''}</p><button id="rm">내 이미지 삭제</button>`:`<form id="img"><label>제공 예시<select name="sample"><option value="1">커피 모양 예시권</option><option value="2">케이크 모양 예시권</option><option value="3">책 모양 예시권</option></select></label><label>또는 직접 업로드 (1MB 이하)<input type="file" name="file" accept="image/png,image/jpeg,image/webp"></label><p class="sub">실제 기프티콘, 교환 코드, 개인정보가 담긴 이미지는 올리지 마세요. 등록하면 화면에서 다시 볼 수 없습니다.</p><label><input type="checkbox" name="confirm" value="true" required>교환할 수 없는 예시 이미지입니다</label><button class="main">등록하고 잠그기</button></form>`}</section>`;
  else if(me.image)h+='<button id="rm">내 이미지 삭제</button>';
  if(p.phase==='active'&&p.leader)h+=`<section><h2>종료일 변경 (팀장)</h2><form id="end">${field('새 종료 시각',`type="datetime-local" name="end_at" min="${localMin()}"`)}<button>변경하기</button></form></section>`;
  if(p.phase==='evaluating'&&!me.submitted)h+=`<section><h2>기여도 평가</h2>${p.members.length>1?scoreForm(p.members.filter(m=>m.id!==p.me)):'<p>혼자인 프로젝트는 평가하지 않습니다.</p>'}</section>`;
  const r=p.result;
  if(r)h+=`<section><h2>내 결과</h2><p>평균 기여도 <b>${r.average.toFixed(2)}점</b> (${r.count}명 평가)<br>내 평가 ${me.submitted?'제출 완료':'미제출'}<br>모의 추첨 대상: ${r.lowest?'예 (최저 평균)':'아니요'}</p>
  <p>${r.no_pool?'전원이 동점이라 추첨할 수 없습니다.':r.lowest?(r.to?`내 예시 이미지의 모의 수령자: ${esc(r.to)}`:'등록한 이미지가 없어 추첨하지 않았습니다.'):r.from.length?`모의 수령: ${r.from.map(esc).join(', ')}의 예시 이미지`:'이번 모의 추첨에서 선정되지 않았습니다.'}</p>
  <p class="sub">마감 전 제출된 동료 점수의 평균(추정치)입니다. 최저 평균인 팀원의 예시 이미지마다 나머지 팀원 중 1명을 한 번 무작위로 뽑습니다. 실제 이미지나 금전은 이동하지 않습니다.</p><a class="btn main" href="#survey/D/real/1">이 방식 평가하기</a><a class="btn" href="#demo/compare">보상 방식 비교 (가상 데이터)</a></section>`;
  h+=`<button id="leave">${p.leader?'프로젝트 전체 삭제':'참여 철회'}</button>`;
  app.innerHTML=h;
  const redo=async t=>{await route();msg(t)};
  on('#copy','click',async()=>{await navigator.clipboard.writeText(p.code);msg('복사했습니다.')});
  on('#img','submit',async()=>{const f=new FormData($('#img'));if(!f.get('file').size)f.delete('file');await api(url+'/image','POST',f);await redo('등록했습니다.')});
  on('#rm','click',async()=>{if(!confirm('이미지를 삭제할까요?'))return;await api(url+'/image','DELETE');await redo('삭제했습니다.')});
  on('#end','submit',async()=>{await api(url+'/end','PUT',{end_at:new Date(new FormData($('#end')).get('end_at')).toISOString()});await redo('종료일을 변경했습니다.')});
  on('#leave','click',async()=>{if(!confirm(p.leader?'모든 팀원의 데이터가 삭제됩니다. 계속할까요?':'참여를 철회할까요? 되돌릴 수 없습니다.'))return;await api(url+'/me','DELETE');go('#')});
  bindScores(async scores=>{await api(url+'/evaluations','POST',{scores});await redo('평가를 제출했습니다.')})}

const load=()=>JSON.parse(sessionStorage.demo||'null')||{order:['B','C','D'].sort(()=>Math.random()-.5),draw:[['B',Math.random()<.5?'A':'D'],['C',Math.random()<.5?'A':'D']]};
const names={B:'방식 B: 기여도 비례 포인트',C:'방식 C: 결과만 공개',D:'시나리오 D: 무작위 모의 추첨'};
const avg={A:14/3,B:2,C:2,D:11/3};
function demo(step){
  const d=load(), save=()=>sessionStorage.demo=JSON.stringify(d);save();
  let h='<span class="tag">가상 프로젝트 체험</span>';
  if(!step)h+=`<h1>대학 축제 기획 발표</h1><p>당신은 A입니다. B, C, D와 2주 동안 발표를 준비했고 참여 정도에 차이가 있었습니다. B와 C는 회의에 자주 빠졌고, D는 자료 제작을 맡았습니다.</p><p>${d.image?'예시 이미지 잠금 완료':'1단계: 예시 이미지를 등록해 보세요.'}</p>${d.image?'<a class="btn main" href="#demo/eval">프로젝트 종료 후 평가하기</a>':'<button class="main" id="lock">예시 커피권 등록하고 잠그기</button>'}`;
  else if(step==='eval')h+=`<h1>팀원 평가</h1>${scoreForm(['B','C','D'].map(x=>({id:x,nickname:x})))}<p class="sub">연습용 입력입니다. 방식 비교에는 모두에게 같은 고정 점수를 사용합니다.</p>`;
  else{const sum=Object.values(avg).reduce((a,b)=>a+b);
    h+=`<h1>결과와 보상 방식 비교</h1><p class="sub">평균 기여도는 동료 점수의 평균입니다. 세 방식 모두 같은 점수를 쓰며 제시 순서는 무작위입니다.</p><table><tr><th>팀원</th><th>평균</th></tr>${Object.entries(avg).map(([k,v])=>`<tr><td>${k}</td><td>${v.toFixed(2)}점</td></tr>`).join('')}</table>`;
    h+=d.order.map((s,i)=>`<section><h2>${names[s]}</h2>${s==='B'?'<p>총 1000 모의 포인트를 평균에 비례해 나눕니다(반올림).</p><p>'+Object.entries(avg).map(([k,v])=>`${k} ${Math.round(1000*v/sum)}P`).join(', ')+'</p>':s==='C'?'<p>기여도만 알려 주고 보상은 배분하지 않습니다.</p>':'<p>최저 평균인 B, C의 예시 이미지마다 A, D 중 1명을 뽑습니다.</p><p>'+d.draw.map(([a,b])=>`${a}의 이미지: ${b}`).join(', ')+'</p>'}<a class="btn" href="#survey/${s}/demo/${i+1}">${d['done'+s]?'응답 완료':'이 방식 평가하기'}</a></section>`).join('')+'<button id="reset">체험 초기화</button>'}
  app.innerHTML=h;
  on('#lock','click',async()=>{d.image=1;save();route()});
  on('#reset','click',async()=>{sessionStorage.removeItem('demo');go('#demo')});
  bindScores(async()=>go('#demo/compare'))}

function survey(s,mode,pos){
  const q={participation_intent:'이 방식이면 프로젝트에 적극적으로 참여하겠다',fairness:'이 방식의 기여도 평가 결과는 공정하다',team_intent:'이 방식을 적용한 팀 프로젝트에 참여하고 싶다',conflict_concern:'팀원 간 평가 갈등이 생길까 걱정된다'};
  const open={factor:'참여 의향에 가장 큰 영향을 준 요소',unfair:'불공정하거나 불편한 부분',improve:'개선할 점'};
  app.innerHTML=`${mode==='demo'?'<span class="tag">가상 프로젝트 체험</span>':''}<h1>${names[s]} 평가</h1><p class="sub">MVP 검증용입니다. 점수, 의견, 방식, 제시 순서, 응답 시각을 별명 없이 저장합니다. 1 전혀 아니다, 7 매우 그렇다.</p><form id="s">${Object.entries(q).map(([k,v])=>field(v+' (1~7)',`type="number" min="1" max="7" name="${k}"`)).join('')}${Object.entries(open).map(([k,v])=>`<label>${v} (선택)<textarea name="${k}" maxlength="500"></textarea></label>`).join('')}<button class="main">응답 보내기</button></form>`;
  on('#s','submit',async()=>{await api('feedback','POST',{...Object.fromEntries(new FormData($('#s'))),scenario:s,mode,position:+pos});if(mode==='demo'){const d=load();d['done'+s]=1;sessionStorage.demo=JSON.stringify(d)}app.innerHTML=`<h1>응답을 저장했습니다</h1><a class="btn main" href="${mode==='demo'?'#demo/compare':'#'}">${mode==='demo'?'다른 방식 보기':'처음으로'}</a>`})}

async function route(){msg();const [a,b,c,d]=location.hash.slice(1).split('/');
  try{if(a==='create'||a==='join')entry(a==='join');else if(a==='p')await project(b);else if(a==='demo')demo(b);else if(a==='survey')survey(b,c,d);else await home()}
  catch(x){app.innerHTML='<a class="btn" href="#">처음으로</a>';msg(x.message)}}
onhashchange=route;route();
