const origin = "https://thomand3.github.io";
const titles = ["BASIS","TEKNIKK / ANNET","SOMMERTID","VINTERTID","ETTER BEHOV"];
const hex = x => typeof x === "string" && /^[0-9a-f]{64}$/.test(x);
const sha = async x => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,"0")).join("");
const cors = {"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type, apikey, authorization","Vary":"Origin","Cache-Control":"no-store","Content-Type":"application/json"};
const response = (data,status=200) => new Response(JSON.stringify(data),{status,headers:cors});
function checkedGroups(input){
 if(!Array.isArray(input)||input.length!==titles.length)throw Error("invalid");
 let ids=new Set(), count=0;
 return input.map((g,i)=>{
  if(!g||g.title!==titles[i]||!Array.isArray(g.items))throw Error("invalid");
  return {title:g.title,items:g.items.map(it=>{
   if(!it||typeof it.id!=="string"||!/^[a-zA-Z0-9_-]{1,90}$/.test(it.id)||ids.has(it.id)||++count>150||typeof it.name!=="string"||!it.name.trim()||it.name.trim().length>100||!Array.isArray(it.people)||!it.people.length||it.people.length>2||it.people.some(p=>p!=="T"&&p!=="A")||new Set(it.people).size!==it.people.length)throw Error("invalid");
   ids.add(it.id);return {id:it.id,name:it.name.trim(),people:["T","A"].filter(p=>it.people.includes(p))};
  })};
 });
}
function checkedState(state){
 const groups=checkedGroups(state?.groups), checks={};
 for(const g of groups)for(const it of g.items)for(const p of it.people){
   const k=it.id+"_"+p;checks[k]=state?.checks?.[k]===true;
 }
 return {groups,checks};
}
Deno.serve(async req=>{
 if(req.headers.get("origin") && req.headers.get("origin")!==origin)return response({error:"forbidden"},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return response({error:"method"},405);
 try{
  if(Number(req.headers.get("content-length")||0)>90000)return response({error:"too_large"},413);
  const raw=await req.text();if(raw.length>90000)return response({error:"too_large"},413);
  const body=JSON.parse(raw),action=body?.action,token=body?.token,p=body?.payload??{};
  if(!hex(token))return response({error:"unauthorized"},401);
  let payload={};
  switch(action){
   case "read":case "reset":case "revoke":break;
   case "init":payload.state=checkedState(p.state);break;
   case "invite":if(!hex(p.invite))throw Error("invalid");payload.invite_hash=await sha(p.invite);break;
   case "join":if(!hex(p.guest))throw Error("invalid");payload.guest_hash=await sha(p.guest);break;
   case "check":if(typeof p.key!=="string"||!(/^[a-zA-Z0-9_-]{1,90}_[TA]$/).test(p.key)||typeof p.value!=="boolean")throw Error("invalid");payload={key:p.key,value:p.value};break;
   case "edit":if(!Number.isSafeInteger(p.catalog_rev)||p.catalog_rev<0)throw Error("invalid");payload={groups:checkedGroups(p.groups),catalog_rev:p.catalog_rev};break;
   default:return response({error:"invalid"},400);
  }
  const secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),api=Deno.env.get("SUPABASE_URL");
  if(!secret||!api)return response({error:"unavailable"},503);
  const upstream=await fetch(api+"/rest/v1/rpc/ukeklar_command",{method:"POST",headers:{"Content-Type":"application/json",apikey:secret,Authorization:"Bearer "+secret},body:JSON.stringify({p_action:action,p_token_hash:await sha(token),p_payload:payload})});
  if(!upstream.ok)return response({error:"unavailable"},503);
  const result=await upstream.json();
  if(result.error){const status={unauthorized:401,forbidden:403,invalid_invite:410,conflict:409,not_initialized:409,unavailable:503}[result.error]||400;return response(result,status)}
  return response(result);
 }catch(e){return response({error:e?.message==="invalid"||e instanceof SyntaxError?"invalid":"unavailable"},e?.message==="invalid"||e instanceof SyntaxError?400:503)}
});
