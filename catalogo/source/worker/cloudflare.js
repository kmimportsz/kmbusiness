import {editPhoto} from './photo-editor.js';
import {catalogOrders} from './catalog-orders.js';
import legacy from './index.js';
import {D1Store} from './d1-store.js';
import adminHtml from './migration-admin.js';
import previewHtml from './preview-customer.js';
const GITHUB='https://kmimportsz.github.io';
const ID=/^[0-9a-f-]{36}$/i;
function text(v,min,max){return typeof v==='string'&&v.trim().length>=min&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v)}
const COPY_MAX={"title":70,"all":30,"bestSellers":30,"budget":30,"newArrivals":30,"sizeLabel":45};
function validCopyText(k,v){return Object.hasOwn(COPY_MAX,k)&&typeof v==='string'&&Boolean(v.trim())&&v.length<=COPY_MAX[k]&&!/[\u0000-\u001f\u007f<>]/u.test(v)}
function validInterfaceTexts(value){
 return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length<=1000&&Object.entries(value).every(([key,text])=>
  key.length>0&&key.length<=400&&typeof text==='string'&&Boolean(text.trim())&&text.length<=600&&!/[\u0000-\u001f\u007f]/u.test(key+text));
}
function validAppearance(value){return value===undefined||(value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([k,v])=>k==='interfaceTexts'?validInterfaceTexts(v):validCopyText(k,v)))}
export function validCatalog(c){return c&&typeof c==='object'&&!Array.isArray(c)&&Object.keys(c).every(k=>['products','phone','collections','replyTime','serviceHours','revision','appearance'].includes(k))&&validAppearance(c.appearance)&&Array.isArray(c.products)&&c.products.length<=500&&/^\d{10,15}$/.test(c.phone||'')&&Number.isSafeInteger(c.revision)&&c.revision>0&&text(c.replyTime||'',0,120)&&text(c.serviceHours||'',0,150)&&c.products.every(p=>p&&Object.keys(p).every(k=>['id','brand','model','size','price','photo','available','description','modelSoldOut'].includes(k))&&ID.test(p.id)&&text(p.brand,1,80)&&text(p.model,1,100)&&text(p.description||'',0,500)&&text(p.size,1,60)&&typeof p.available==='boolean'&&(p.modelSoldOut===undefined||typeof p.modelSoldOut==='boolean')&&typeof p.price==='number'&&Number.isFinite(p.price)&&p.price>0&&p.price<=100000&&/^\/images\/[0-9a-f-]{36}$/i.test(p.photo||''))&&new Set(c.products.map(p=>p.id)).size===c.products.length&&c.collections&&Object.keys(c.collections).every(k=>['bestSellers','budget','newArrivals'].includes(k))&&Object.values(c.collections).every(a=>Array.isArray(a)&&a.length<=500&&a.every(id=>typeof id==='string'&&ID.test(id)))}
function formatProductText(value,field){
 const letters=value.match(/\p{Lu}|\p{Ll}/gu)||[];
 const sizeCode=/^(?:PP|P|M|G|GG|XG|XGG|XXG|EG|EXG|XS|S|L|XL|XXL|XXXL|[2-6]XL|[2-6]GG)$/u;
 const preserve=field==='size'?sizeCode.test(value.trim()):/^K&M$/u.test(value.trim());
 const fullCaps=letters.length>0&&letters.every(letter=>/\p{Lu}/u.test(letter));
 const text=fullCaps&&!preserve?value.toLocaleLowerCase('pt-BR'):value;
 return text.replace(/(^|\s)([^\p{L}\p{N}\s]*)(\p{Ll})/gu,(_,space,prefix,letter)=>space+prefix+letter.toLocaleUpperCase('pt-BR'));
}
function capitalizeCatalog(catalog){
 for(const product of catalog.products){
  for(const key of ['brand','model','size'])product[key]=formatProductText(product[key],key);
 }
 return catalog;
}
function reply(r,v,status=200){return cors(r,new Response(v===null?null:JSON.stringify(v),{status,headers:{'content-type':'application/json','cache-control':'no-store'}}))}
function cors(r,res){const h=new Headers(res.headers),origin=r.headers.get('origin');if(origin===GITHUB||origin===new URL(r.url).origin)h.set('access-control-allow-origin',origin);else h.delete('access-control-allow-origin');h.set('access-control-allow-methods','GET,POST,PUT,OPTIONS');h.set('access-control-allow-headers','Authorization,Content-Type');h.set('access-control-expose-headers','Content-Disposition');h.set('vary','Origin');h.set('x-content-type-options','nosniff');return new Response(res.body,{status:res.status,headers:h})}
async function verify(r,e){const match=/^Bearer ([A-Za-z0-9_.-]{100,8192})$/.exec(r.headers.get('authorization')||'');if(!match||!e.ADMIN_EMAIL||!e.FIREBASE_API_KEY)return null;try{const res=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(e.FIREBASE_API_KEY),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({idToken:match[1]}),signal:AbortSignal.timeout(8000)});if(!res.ok)return null;const {users}=await res.json(),u=users?.[0];if(!u||u.disabled||u.emailVerified!==true||u.email?.toLowerCase()!==e.ADMIN_EMAIL.toLowerCase()||!u.localId)return null;return u}catch{return null}}
async function saveCatalog(r,e,bucket){let c;try{const raw=await r.text();if(raw.length>400000)return reply(r,{error:'Catálogo muito grande.'},413);c=JSON.parse(raw)}catch{return reply(r,{error:'Dados inválidos.'},400)}if(!validCatalog(c)||!validCatalog(capitalizeCatalog(c)))return reply(r,{error:'Revise os dados do catálogo.'},400);const prior=await bucket.get('catalog.json');if(!prior)return reply(r,{error:'Migração ainda não inicializada.'},503);const previous=await prior.json();if(c.revision!==previous.revision)return reply(r,{error:'Catálogo alterado em outra sessão. Atualize a página antes de salvar.'},409);for(const path of new Set(c.products.map(p=>p.photo))){if(!await bucket.head('photos/'+path.slice(8)))return reply(r,{error:'Foto não encontrada.'},400)}
 for(const path of new Set(previous.products.map(p=>p.photo))){const key='photos/'+path.slice(8),backup='backups/'+key;if(!await bucket.head(backup)){const photo=await bucket.get(key);if(!photo)return reply(r,{error:'Foto anterior não encontrada. Alteração cancelada.'},409);await bucket.put(backup,photo.body,{httpMetadata:photo.httpMetadata})}}
 await bucket.put('backups/catalog/'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID()+'.json',JSON.stringify(previous),{httpMetadata:{contentType:'application/json'}});
 const ids=new Set(c.products.map(p=>p.id));c.collections=Object.fromEntries(['bestSellers','budget','newArrivals'].map(k=>[k,[...new Set((c.collections[k]||[]).filter(id=>ids.has(id)))]]));c.revision++;
 const saved=await bucket.put('catalog.json',JSON.stringify(c),{onlyIf:{etagMatches:prior.etag},httpMetadata:{contentType:'application/json'}});return saved?reply(r,{ok:true,revision:c.revision}):reply(r,{error:'Conflito de sincronização. Atualize a página.'},409)
}
export default {async fetch(r,e,ctx){try{const u=new URL(r.url),origin=r.headers.get('origin');if(origin&&origin!==GITHUB&&origin!==u.origin)return reply(r,{error:'Origem inválida.'},403);if(r.method==='OPTIONS')return reply(r,null,204);const bucket=new D1Store(e.DB);
 if(u.pathname==='/health'&&r.method==='GET'){const row=await bucket.get('catalog.json');const c=row?await row.json():null;return reply(r,{ok:!!c,mode:'apparel-staging',products:c?.products.length??null,revision:c?.revision??null},c?200:503)}
 if(u.pathname==='/preview'&&r.method==='GET')return new Response(previewHtml,{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex,nofollow','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
 if(u.pathname==='/admin'&&r.method==='GET')return new Response(adminHtml,{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex,nofollow','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
 if(u.pathname==='/api/catalog'&&r.method==='GET'){const row=await bucket.get('catalog.json');return row?reply(r,capitalizeCatalog(await row.json())):reply(r,{error:'Catálogo ainda não inicializado.'},503)}
 if(u.pathname==='/api/orders')return await catalogOrders(r,e,bucket,reply,verify,async address=>{
  const request=new Request(new URL('/api/delivery/quote',r.url),{method:'POST',body:JSON.stringify(address)});
  const quote=await (await legacy.fetch(request,{...e,BUCKET:bucket},ctx)).json();
  return quote.status==='quoted'?quote.feeCents:null;
 });
 // Keep delivery code independent; without its private credentials the existing code safely returns a pending quote.
 const isWrite=r.method!=='GET'&&r.method!=='HEAD';const privateRoute=u.pathname==='/api/photo-edit'||u.pathname==='/api/export'||u.pathname==='/api/insights'||u.pathname==='/api/diagnostics/status'||(u.pathname==='/api/catalog'&&isWrite)||u.pathname==='/api/upload'||(u.pathname==='/api/catalog-visit'&&r.method==='GET');
 const admin=privateRoute||u.pathname==='/api/session'?await verify(r,e):null;if(u.pathname==='/api/session')return reply(r,{admin:!!admin});if(privateRoute&&!admin)return reply(r,{error:'Acesso restrito.'},401);if(privateRoute&&isWrite&&!origin)return reply(r,{error:'Origem inválida.'},403);
 if(u.pathname==='/api/photo-edit')return r.method==='POST'?await editPhoto(r,e,reply,cors):reply(r,{error:'Método inválido.'},405);
 if(u.pathname==='/api/catalog'&&r.method==='PUT')return await saveCatalog(r,e,bucket);
 if(u.pathname==='/api/catalog')return reply(r,{error:'Método inválido.'},405);
 if(u.pathname==='/api/upload'&&r.method==='POST'){const type=r.headers.get('content-type'),data=new Uint8Array(await r.clone().arrayBuffer());if(data.length<12||data.length>5*1024*1024)return reply(r,{error:'Foto inválida ou muito grande.'},400);const jpg=data[0]===255&&data[1]===216&&data[2]===255,png=data[0]===137&&data[1]===80&&data[2]===78&&data[3]===71,webp=String.fromCharCode(...data.slice(0,4))==='RIFF'&&String.fromCharCode(...data.slice(8,12))==='WEBP';if(!((type==='image/jpeg'&&jpg)||(type==='image/png'&&png)||(type==='image/webp'&&webp)))return reply(r,{error:'Use uma imagem JPG, PNG ou WebP válida.'},400)}
 if(!['/api/export','/api/insights','/api/diagnostics/status','/api/upload','/api/catalog-visit','/api/telemetry','/api/delivery/cep','/api/delivery/quote'].includes(u.pathname)&&!/^\/images\/[a-f0-9-]{36}$/i.test(u.pathname))return reply(r,{error:'Não encontrado.'},404);
 const headers=new Headers(r.headers);headers.delete('oai-authenticated-user-email');headers.delete('oai-authenticated-user-id');headers.delete('authorization');if(admin){headers.set('oai-authenticated-user-email',admin.email);headers.set('oai-authenticated-user-id',admin.localId)}const target=new URL(r.url);if(origin===GITHUB)target.hostname='kmimportsz.github.io';const safe=new Request(target.toString(),{method:r.method,headers,...(isWrite?{body:r.body}:{})});const result=await legacy.fetch(safe,{...e,BUCKET:bucket},ctx);return cors(r,result)
 }catch{return reply(r,{error:'Não foi possível concluir a solicitação.'},500)}}};
