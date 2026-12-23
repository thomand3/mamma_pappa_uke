const SYNC_CONFIG={"endpoint":"https://haesrhqngndhhxdnqnqa.supabase.co/functions/v1/ukeklar-sync","key":"sb_publishable_xXmO4xLjOh_-1WifBJtAlA_4cPScwhz"};
const APP_URL='https://thomand3.github.io/mamma_pappa_uke/';
const LINK_KEY='ukeklarSharedConnection_v1',CACHE_KEY='ukeklarSharedCache_v1',PENDING_KEY='ukeklarPendingJoin_v1';
let sharedConnection=null,remoteReady=false,remoteRev=-1,catalogRev=-1,editBaseCatalog=-1,sharedBusy=false,polling=false,lastPoll=0,lastActivity=Date.now(),inviteUrl='';
const tokenPattern=/^[0-9a-f]{64}$/;
function createToken(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')}
function getLocal(key){try{return JSON.parse(localStorage.getItem(key)||'null')}catch(e){return null}}
function setLocal(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true}catch(e){return false}}
function removeLocal(key){try{localStorage.removeItem(key)}catch(e){}}
function setSync(text,state='local'){$('sync-text').textContent=text;$('sync-line').dataset.state=state}
function dialogMessage(text,warning=false){$('dialog-message').textContent=text;$('dialog-message').classList.toggle('dialog-warning',warning)}
function updateControls(){
 const blocked=!!sharedConnection&&(!remoteReady||sharedBusy);
 for(const el of $('groups').querySelectorAll('[data-key]'))el.disabled=blocked;
 $('edit').disabled=blocked;$('reset').disabled=blocked;
 $('save').disabled=blocked||(!!sharedConnection&&!!draft&&editBaseCatalog!==catalogRev);
 $('connect-btn').disabled=sharedBusy;$('new-invite').disabled=sharedBusy||!remoteReady;$('revoke-guest').disabled=sharedBusy||!remoteReady;
 $('disconnect').disabled=sharedBusy;
}
function renderConnection(){
 $('connect-form').hidden=!!sharedConnection;
 $('connected-panel').hidden=!sharedConnection;
 $('owner-panel').hidden=sharedConnection?.role!=='owner';
 $('connection-info').textContent=sharedConnection?.role==='owner'?'Du administrerer felleslisten. Lag en privat engangslenke til den andre forelderen. En ny innløst invitasjon erstatter tidligere tilgang.':'Du er tilkoblet den felles pakkelisten. Endringer synkroniseres automatisk når appen er åpen.';
 $('invite-result').hidden=!inviteUrl||sharedConnection?.role!=='owner';
 $('invite-link').value=inviteUrl;
 $('storage-note').textContent=sharedConnection?'Felles pakkeliste · Endringer synkroniseres når appen er på nett.':'Pakkelisten og kryssene lagres på denne enheten.';
 updateControls();
}
async function syncApi(action,token,payload={}){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);
 try{
  const res=await fetch(SYNC_CONFIG.endpoint,{method:'POST',headers:{'Content-Type':'application/json',apikey:SYNC_CONFIG.key},body:JSON.stringify({action,token,payload}),signal:ctrl.signal,cache:'no-store'});
  const data=await res.json();
  if(!res.ok||data.error){const e=new Error(data.error||'unavailable');e.data=data;throw e}
  return data;
 }finally{clearTimeout(timer)}
}
function acceptRemote(data){
 if(!data?.state||!Array.isArray(data.state.groups)||!Number.isSafeInteger(data.rev)||!Number.isSafeInteger(data.catalog_rev))throw Error('unavailable');
 if(data.rev<remoteRev)return;
 const changed=data.rev!==remoteRev;
 remoteRev=data.rev;catalogRev=data.catalog_rev;remoteReady=true;
 if(changed){groups=copy(data.state.groups);checks=normalizeChecks(groups,data.state.checks||{});setLocal(CACHE_KEY,{groups,checks,rev:remoteRev,catalog_rev:catalogRev});renderNormal()}
 setSync('Felles liste · Synkronisert','ok');updateControls();
}
function syncFailure(e){
 remoteReady=false;
 const denied=['unauthorized','forbidden','invalid_invite'].includes(e?.message);
 setSync(denied?'Felles liste · Ingen tilgang':'Felles liste · Frakoblet','error');
 updateControls();
}
async function refreshShared(){
 if(!sharedConnection||sharedBusy||polling||document.hidden)return;
 const connection=sharedConnection;
 polling=true;lastPoll=Date.now();
 try{const data=await syncApi('read',connection.token);if(sharedConnection===connection&&!sharedBusy)acceptRemote(data)}
 catch(e){if(sharedConnection===connection&&!sharedBusy)syncFailure(e)}
 finally{polling=false}
}
async function remoteAction(action,payload={}){
 if(!sharedConnection||sharedBusy||!remoteReady)return null;
 const connection=sharedConnection;
 sharedBusy=true;setSync('Felles liste · Lagrer …','busy');updateControls();
 try{const data=await syncApi(action,connection.token,payload);if(sharedConnection!==connection)return null;acceptRemote(data);return data}
 catch(e){
  if(sharedConnection===connection){if(e.message==='conflict'&&e.data?.state){acceptRemote(e.data);setSync('Listen ble endret på annen enhet','error')}else syncFailure(e)}
  throw e;
 }finally{sharedBusy=false;updateControls()}
}
async function sharedCheck(key,value){
 try{await remoteAction('check',{key,value});renderNormal();updateControls()}
 catch(e){renderNormal();updateControls();message('Krysset ble ikke bekreftet. Venter på kontakt med felleslisten.');refreshShared()}
}
async function sharedReset(){
 try{const done=await remoteAction('reset');if(done)message('Kryssene er nullstilt for begge.')}
 catch(e){message('Nullstillingen ble ikke bekreftet. Prøv igjen når listen er synkronisert.');refreshShared()}
}
async function saveSharedDraft(){
 if(!draft||!remoteReady||sharedBusy)return;
 const problem=validateDraft();
 if(problem){$('error').hidden=false;$('error').textContent=problem.text;return}
 const newGroups=copy(draft);
 for(const g of newGroups)for(const it of g.items)it.name=it.name.trim();
 try{const done=await remoteAction('edit',{groups:newGroups,catalog_rev:editBaseCatalog});if(done){leaveEdit();message('Felleslisten er lagret.');updateControls()}}
 catch(e){$('error').hidden=false;$('error').textContent=e.message==='conflict'?'Den andre forelderen har redigert listen samtidig. Dine endringer er ikke lagret. Avbryt og åpne redigering på nytt.':'Endringene ble ikke bekreftet. Behold redigeringen og prøv igjen når nettforbindelsen er tilbake.';if(e.message==='conflict')$('save').disabled=true;else refreshShared()}
}
function parseCode(input){
 let str=input.trim();
 try{if(str.includes('#'))str=new URL(str).hash.slice(1)}catch(e){}
 if(str.startsWith('ukeklar='))str=str.slice(8);
 const m=str.match(/^(eier|invitasjon)-([0-9a-f]{64})$/);
 return m?{type:m[1],token:m[2]}:null;
}
async function connectWithCode(){
 if(sharedBusy||sharedConnection)return;
 const code=parseCode($('connect-code').value);
 if(!code){dialogMessage('Koden er ikke gyldig. Lim inn hele koden eller invitasjonslenken.',true);return}
 sharedBusy=true;updateControls();dialogMessage('Kobler til …');
 try{
  let data,token=code.token;
  if(code.type==='eier'){
   data=await syncApi('read',token);
   if(data.role!=='owner')throw Error('unauthorized');
   if(!data.state)data=await syncApi('init',token,{state:{groups:copy(groups),checks:copy(checks)}});
  }else{
   const oldPending=getLocal(PENDING_KEY);
   const guest=oldPending?.invite===code.token&&tokenPattern.test(oldPending.token)?oldPending.token:createToken();
   setLocal(PENDING_KEY,{invite:code.token,token:guest});
   try{data=await syncApi('read',guest)}catch(e){if(e.message!=='unauthorized')throw e;data=await syncApi('join',code.token,{guest})}
   token=guest;
  }
  if(!data?.state||!['owner','guest'].includes(data.role))throw Error('not_initialized');
  sharedConnection={token,role:data.role};
  if(!setLocal(LINK_KEY,sharedConnection)){
   sharedConnection=null;throw Error('storage')
  }
  removeLocal(PENDING_KEY);
  remoteRev=-1;acceptRemote(data);$('connect-code').value='';renderConnection();dialogMessage('Denne telefonen er nå koblet til felleslisten.');
 }catch(e){dialogMessage(({invalid_invite:'Invitasjonen er utløpt eller allerede brukt. Be om en ny.',unauthorized:'Koden er ikke gyldig.',not_initialized:'Eieren må koble til sin telefon først.',storage:'Nettleseren tillater ikke lagring. Prøv fra den installerte appen.'})[e.message]||'Fikk ikke kontakt med felleslisten. Prøv igjen.',true)}
 finally{sharedBusy=false;updateControls()}
}
async function createInvite(){
 if(!sharedConnection||sharedConnection.role!=='owner'||sharedBusy)return;
 const invitation=createToken();
 try{const data=await remoteAction('invite',{invite:invitation});if(!data)return;inviteUrl=APP_URL+'#ukeklar=invitasjon-'+invitation;renderConnection();dialogMessage('Del lenken kun med den andre forelderen. Den kan brukes én gang.')}
 catch(e){dialogMessage('Kunne ikke lage invitasjonen. Prøv igjen når listen er synkronisert.',true);refreshShared()}
}
async function copyInvite(){
 if(!inviteUrl)return;
 try{await navigator.clipboard.writeText(inviteUrl);dialogMessage('Lenken er kopiert.')}catch(e){$('invite-link').focus();$('invite-link').select();dialogMessage('Marker og kopier lenken.')}
}
async function sendInvite(){
 if(!inviteUrl)return;
 if(typeof navigator.share==='function'){
  try{await navigator.share({title:'Ukeklar – felles pakkeliste',text:'Koble til vår felles pakkeliste. Hvis du allerede har Ukeklar på hjemskjermen, kan du lime inn denne lenken via delingsknappen i appen.',url:inviteUrl});return}catch(e){if(e.name==='AbortError')return}
 }
 await copyInvite();
}
async function revokeGuest(){
 if(!confirm('Trekk tilbake den andre telefonens tilgang? Du kan invitere på nytt senere.'))return;
 try{const data=await remoteAction('revoke');if(data){inviteUrl='';renderConnection();dialogMessage('Tilgangen er trukket tilbake.')}}
 catch(e){dialogMessage('Kunne ikke bekrefte at tilgangen er trukket tilbake.',true);refreshShared()}
}
function disconnectShared(){
 if(!confirm('Koble fra denne enheten? Felleslisten beholdes på serveren, men denne telefonen viser den opprinnelige lokale listen.'))return;
 sharedConnection=null;remoteReady=false;remoteRev=-1;catalogRev=-1;inviteUrl='';
 removeLocal(LINK_KEY);removeLocal(CACHE_KEY);groups=copy(DEFAULT_GROUPS);checks={};restore();renderNormal();renderConnection();setSync('Lokal pakkeliste');dialogMessage('Denne telefonen er koblet fra.');
}
function openShare(){if(draft){message('Avslutt redigering før du åpner felleslisten.');return}renderConnection();dialogMessage('');$('shared-dialog').showModal();refreshShared()}
$('share-list').addEventListener('click',openShare);
$('close-share').addEventListener('click',()=>$('shared-dialog').close());
$('connect-btn').addEventListener('click',connectWithCode);
$('connect-code').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();connectWithCode()}});
$('new-invite').addEventListener('click',createInvite);
$('send-invite').addEventListener('click',sendInvite);
$('copy-invite').addEventListener('click',copyInvite);
$('revoke-guest').addEventListener('click',revokeGuest);
$('disconnect').addEventListener('click',disconnectShared);
const oldLink=getLocal(LINK_KEY);
if(oldLink&&tokenPattern.test(oldLink.token)&&['owner','guest'].includes(oldLink.role)){
 sharedConnection=oldLink;
 const cached=getLocal(CACHE_KEY);
 if(cached&&Array.isArray(cached.groups)){groups=cached.groups;checks=normalizeChecks(groups,cached.checks||{});renderNormal()}
 setSync('Felles liste · Kobler til …','busy');renderConnection();refreshShared();
}
const urlCode=parseCode(location.hash.slice(1));
if(urlCode){
 history.replaceState(null,'',location.pathname+location.search);
 if(!sharedConnection){$('connect-code').value=urlCode.type+'-'+urlCode.token;openShare()}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){lastActivity=Date.now();refreshShared()}});
window.addEventListener('focus',()=>{lastActivity=Date.now();refreshShared()});
window.addEventListener('online',refreshShared);
window.addEventListener('pointerdown',()=>{lastActivity=Date.now()},{passive:true});
setInterval(()=>{const interval=Date.now()-lastActivity>120000?30000:6000;if(Date.now()-lastPoll>=interval)refreshShared()},3000);
renderConnection();
