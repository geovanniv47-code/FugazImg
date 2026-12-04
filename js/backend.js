/* FugazImg backend — shared by both panels */
const db=window.supabase.createClient('https://lkachsgimvoepthfkcfq.supabase.co','sb_publishable_5xlTMuqG3JT8JGkdDumGfw_gdHa6nq7');
const bucket=db.storage.from('fugaz-private');let currentUser=null;let busy=false;let lastLoad=0;
function checked(r){if(r.error)throw new Error(r.error.message);return r.data}
function failure(e){console.error(e);toast('Error: '+(e.message||'Operación no disponible'))}
async function loadFolders(){const rows=checked(await db.from('fugaz_folders').select('*,fugaz_files(*)').order('created_at',{ascending:false}));State.folders=await Promise.all(rows.map(async f=>({id:f.id,owner:f.owner_id,name:f.name,created:Date.parse(f.created_at),expires:Date.parse(f.expires_at),token:f.share_token,views:Number(f.views),downloads:f.downloads,files:await Promise.all(f.fugaz_files.map(async x=>{const ttl=Math.max(1,Math.min(300,Math.floor((Date.parse(f.expires_at)-Date.now())/1000)));const a=await bucket.createSignedUrl(x.path,ttl);return {id:x.id,name:x.name,path:x.path,type:x.kind,size:x.size,url:a.data?.signedUrl||'',urlExpires:Date.now()+ttl*1000}}))})));lastLoad=Date.now();if(State.folder&&!findFolder(State.folder))State.folder=null}
async function refresh(){await loadFolders();await loadVisitStats();await loadAdminData();render()}
async function action(fn){if(busy)return;busy=true;try{await fn()}catch(e){failure(e)}finally{busy=false;if(visitSyncPending)scheduleVisitSync()}}
function backendInit(){State.folders=[];State.events=[];if(typeof Admin!=='undefined'){Admin.users=[];Admin.audit=[]}
api.crearCarpeta=async name=>checked(await db.from('fugaz_folders').insert({name}).select().single());
api.subirArchivo=async(f,file,progress)=>{const mime=await validateUpload(file);const id=crypto.randomUUID(),path=f.id+'/'+id;progress(10);checked(await bucket.upload(path,file,{upsert:false,contentType:mime}));try{checked(await db.from('fugaz_files').insert({id,folder_id:f.id,name:file.name,kind:mime.startsWith('image/')?'image':mime.startsWith('video/')?'video':'document',size:file.size,path}))}catch(e){await bucket.remove([path]);throw e}progress(100)};
api.generarEnlace=async f=>checked(await db.rpc('fugaz_share',{fid:f.id}));
api.registrarVista=()=>{};
api.borrarArchivo=async(f,x)=>{checked(await bucket.remove([x.path]));checked(await db.from('fugaz_files').delete().eq('id',x.id))};
api.borrarCarpeta=async f=>{const objects=checked(await bucket.list(f.id,{limit:1000}));if(objects.length)checked(await bucket.remove(objects.map(x=>f.id+'/'+x.name)));checked(await db.from('fugaz_folders').delete().eq('id',f.id))};
newFolder=function(){show('<h2>Nueva carpeta</h2><form id="real-create"><input name="nombre" required maxlength="80" placeholder="Nombre de la carpeta"><button class="primary">Crear carpeta</button></form>');document.querySelector('#real-create').onsubmit=e=>{e.preventDefault();const name=e.target.elements.nombre.value.trim();if(!name)return;action(async()=>{const f=await api.crearCarpeta(name);await loadFolders();modal.close();openFolder(f.id);toast('Carpeta creada')})}};
share=function(id){const f=findFolder(id);if(!f)return;show('<h2>Compartir carpeta</h2><p>'+esc(f.name)+'</p>'+(f.token?'<input readonly value="'+esc(link(f))+'"><button id="real-copy">Copiar enlace</button><p><a target="_blank" rel="noopener" href="'+esc(link(f))+'">Abrir vista pública</a></p><p>'+clock(f)+'</p><button id="real-end">Dejar de compartir</button>':'<p>El enlace expirará en 24 horas.</p><button class="blue" id="real-share">Generar enlace</button>')+'<p><label><input type="checkbox" id="real-download" '+(f.downloads?'checked':'')+'> Permitir descargas</label></p>');const g=document.querySelector('#real-share');if(g)g.onclick=()=>action(async()=>{await api.generarEnlace(f);await refresh();share(id)});const c=document.querySelector('#real-copy');if(c)c.onclick=()=>copyLink(id);const end=document.querySelector('#real-end');if(end)end.onclick=()=>removeFolder(id,true);document.querySelector('#real-download').onchange=e=>action(async()=>{checked(await db.from('fugaz_folders').update({downloads:e.target.checked}).eq('id',id));await loadFolders();render()})};
removeFolder=function(id){if(!confirm('¿Borrar esta carpeta y todos sus archivos?'))return;action(async()=>{const f=findFolder(id);if(!f)return;await api.borrarCarpeta(f);modal.close();go('Mis carpetas');await refresh();toast('Carpeta eliminada')})};
deleteFile=function(id,xid){if(!confirm('¿Eliminar este archivo?'))return;action(async()=>{const f=findFolder(id),x=f?.files.find(a=>a.id===xid);if(!x)return;await api.borrarArchivo(f,x);await refresh()})};
deleteSelected=function(id){if(!State.selected.size||!confirm('¿Eliminar archivos seleccionados?'))return;action(async()=>{const f=findFolder(id);for(const x of f.files.filter(x=>State.selected.has(x.id)))await api.borrarArchivo(f,x);State.selected.clear();await refresh()})};
upload=function(id,files){const list=Array.from(files);action(async()=>{const f=findFolder(id);if(!f)return;const box=document.querySelector('#progress');for(const file of list){const p=document.createElement('div'),bar=document.createElement('progress');p.textContent=file.name;bar.max=100;p.append(bar);box?.append(p);await api.subirArchivo(f,file,v=>bar.value=v)}await refresh();toast('Archivos subidos')})};
if(typeof Admin!=='undefined'){adminRename=function(id,xid){const f=findFolder(id),x=xid?f?.files.find(a=>a.id===xid):f;if(!x)return;const name=prompt('Nuevo nombre',x.name)?.trim();if(!name)return;action(async()=>{checked(await db.from(xid?'fugaz_files':'fugaz_folders').update({name}).eq('id',xid||id));await refresh()})};adminUsers=realAdminUsers;adminLogs=realAdminLogs;adminBlock=realAdminBlock}
}
async function bootBackend(){backendInit();try{if(publicToken){try{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);let res;try{res=await fetch(mediaEndpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:publicToken}),signal:controller.signal})}finally{clearTimeout(timer)}if(!res.ok)throw Error('No se pudo comprobar el enlace');const d=await res.json();if(!d?.folder||!Array.isArray(d.folder.files)||!d.session)throw Error('Respuesta incompleta');mediaSession=d.session;State.folders=[{...d.folder,token:publicToken,views:0,files:d.folder.files.map(x=>({...x,urlExpires:d.urlExpires}))}];if(typeof publicLoadState!=='undefined')publicLoadState='ready';render();startMediaRenewal()}catch(e){console.warn('Galería pública no disponible',e);if(typeof publicLoadState!=='undefined')publicLoadState='unavailable';render()}return}const authResult=await db.auth.getUser();if(authResult.error){if(authResult.error.name==='AuthSessionMissingError'||authResult.error.status===401||authResult.error.status===403){location.replace(new URL('login.html',location.href).href);return}throw authResult.error}currentUser=authResult.data.user;if(!currentUser){location.replace(new URL('login.html',location.href).href);return}if(!checked(await db.rpc('fugaz_account_active'))){await db.auth.signOut();location.replace('login.html');return}await requireLegalAcceptance();State.prefs.name=currentUser.user_metadata?.full_name||'Usuario';await Promise.all([loadPreferences(),loadFolders(),loadAdminData()]);restoreVisitRoute();await loadVisitStats();render();startVisitRealtime();startMediaRenewal();setInterval(()=>syncVisitRealtime(),15000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncVisitRealtime()});window.addEventListener('focus',()=>syncVisitRealtime());window.addEventListener('pageshow',()=>syncVisitRealtime());window.addEventListener('online',()=>syncVisitRealtime())}catch(e){failure(e);render()}}

let visitStats=null;
async function loadVisitStats(){try{visitStats=checked(await db.rpc('fugaz_visit_stats'));State.events=(visitStats.recent||[]).map(e=>({name:findFolder(e.folder)?.name||'Carpeta eliminada o vencida',time:Date.parse(e.time)}))}catch(e){visitStats=null;State.events=[];console.warn(e)}}
function todayViews(){return visitStats?Number(visitStats.today):'—'}
function weeklyBars(){if(!visitStats)return '<p>Estadísticas no disponibles.</p>';const days=visitStats.days||[],max=Math.max(1,...days.map(d=>Number(d.count)));return days.map(d=>'<div title="'+esc(d.day+' · '+d.count+' vistas')+'" style="height:'+Math.max(1,100*Number(d.count)/max)+'%;opacity:'+(Number(d.count)?1:.15)+'"></div>').join('')}
function weeklyLabels(){return (visitStats?.days||[]).map(d=>new Date(d.day+'T12:00:00').toLocaleDateString('es-MX',{weekday:'short'})).join(' · ')}
function visitChart(){if(!visitStats)return '<p>Estadísticas no disponibles.</p>';const h=visitStats.hours||[],max=Math.max(1,...h.map(x=>Number(x.count))),pts=h.map((x,i)=>[i*390/Math.max(1,h.length-1)+5,140-125*Number(x.count)/max]);const line=pts.map((p,i)=>(i?'L':'M')+p.join(' ')).join(' ');return '<svg class="chart" viewBox="0 0 400 170" role="img" aria-label="Vistas reales de las últimas 24 horas"><path d="'+line+' L395 140 L5 140 Z" fill="#9b85ed" opacity=".3"/><path d="'+line+'" fill="none" stroke="#a99aff" stroke-width="3"/>'+pts.map((p,i)=>'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="3" fill="#83e6ed"><title>'+Number(h[i].count)+' vistas</title></circle>').join('')+'<g fill="currentColor" font-size="11"><text x="5" y="163">Hace 23 h</text><text x="395" y="163" text-anchor="end">Ahora</text></g></svg>'}

/* V10.2 — Realtime only for authenticated visit events, with polling fallback */
let visitChannel=null,visitSyncTimer=null,visitSyncRunning=false,visitSyncPending=false,visitUnread=0,visitLiveStatus='Conectando';
const receivedVisits=new Set();
function updateVisitNodes(){
 document.querySelectorAll('[data-views]').forEach(e=>{e.textContent=e.dataset.views==='all'?totalViews():e.dataset.views==='today'?todayViews():findFolder(e.dataset.views)?.views||0});
 const bell=document.querySelector('button[aria-label="Notificaciones"]');
 if(bell){bell.textContent=visitUnread?'♧ '+(visitUnread>99?'99+':visitUnread):'♧';bell.title=visitLiveStatus}
}
async function syncVisitRealtime(){
 if(publicToken||!currentUser)return;
 if(document.hidden||busy||visitSyncRunning){visitSyncPending=true;return}
 visitSyncRunning=true;visitSyncPending=false;
 try{
  const rows=checked(await db.from('fugaz_folders').select('id,views'));
  let gained=0,lastName='';
  for(const row of rows){const f=findFolder(row.id);if(f){const next=Number(row.views);if(next>f.views){gained+=next-f.views;lastName=f.name}f.views=next}}
  const previous=JSON.stringify(visitStats);await loadVisitStats();
  if(gained&&State.prefs.notifications){visitUnread+=gained;if(!document.hidden)toast(gained===1?'Nueva vista · '+lastName:gained+' nuevas vistas')}
  if((gained||previous!==JSON.stringify(visitStats))&&!State.folder&&!modal.open&&!document.activeElement?.matches('input,textarea,select'))render();
  updateVisitNodes();
 }catch(e){console.warn('Visit sync',e)}
 finally{visitSyncRunning=false;if(visitSyncPending&&!document.hidden&&!busy)scheduleVisitSync()}
}
function scheduleVisitSync(){clearTimeout(visitSyncTimer);visitSyncTimer=setTimeout(()=>syncVisitRealtime(),350)}
function openVisitNotifications(){
 visitUnread=0;updateVisitNodes();
 show('<h2>Notificaciones</h2><p>'+esc(visitLiveStatus)+'</p>'+ (State.events.slice(0,15).map(e=>'<p>Nueva vista · '+esc(e.name)+'<br>'+esc(new Date(e.time).toLocaleString('es-MX'))+'</p>').join('')||'<p>Sin visitas registradas.</p>'))
}
function startVisitRealtime(){
 if(visitChannel||!currentUser||publicToken)return;
 const opts={event:'INSERT',schema:'public',table:'fugaz_visit_events'};
 if(currentUser.app_metadata?.fugaz_role!=='superadmin'||typeof Admin==='undefined')opts.filter='owner_id=eq.'+currentUser.id;
 visitChannel=db.channel('fugaz-visits-'+currentUser.id).on('postgres_changes',opts,payload=>{
  const e=payload.new;if(!e||receivedVisits.has(e.id))return;
  if(opts.filter&&e.owner_id!==currentUser.id)return;
  receivedVisits.add(e.id);if(receivedVisits.size>500)receivedVisits.delete(receivedVisits.values().next().value);
  /* Count and notify from authoritative database delta to avoid duplicates. */
  updateVisitNodes();scheduleVisitSync();
 }).subscribe(status=>{
  visitLiveStatus=status==='SUBSCRIBED'?'En tiempo real':'Actualización automática de respaldo';
  if(status==='SUBSCRIBED')scheduleVisitSync();
  updateVisitNodes()
 });
 const baseRender=render;render=function(){baseRender();saveVisitRoute();updateVisitNodes()};
 updateVisitNodes();
}

function visitRouteKey(){return 'fugaz-route:'+location.pathname+':'+currentUser.id}
function saveVisitRoute(){if(!currentUser||publicToken||previewId)return;try{sessionStorage.setItem(visitRouteKey(),JSON.stringify({page:typeof Admin==='undefined'?State.page:Admin.page,folder:State.folder||null}))}catch(e){console.warn(e)}}
function restoreVisitRoute(){if(!currentUser||publicToken)return;try{const route=JSON.parse(sessionStorage.getItem(visitRouteKey())||'null');if(!route)return;const isAdmin=typeof Admin!=='undefined';const pages=isAdmin?['Inicio','Carpetas','Usuarios','Registro','Ajustes']:['Inicio','Mis carpetas','Enlaces activos','Estadísticas de vistas','Ajustes'];if(pages.includes(route.page)){if(isAdmin)Admin.page=route.page;else State.page=route.page}if(route.folder&&findFolder(route.folder))State.folder=route.folder}catch(e){console.warn(e)}}

let adminDataError='';
async function loadAdminData(){if(typeof Admin==='undefined'||!currentUser)return;try{const [users,logs]=await Promise.all([db.rpc('fugaz_admin_users'),db.from('fugaz_admin_audit').select('id,actor_id,action,subject_id,created_at').order('created_at',{ascending:false}).limit(100)]);Admin.users=checked(users);Admin.audit=checked(logs);adminDataError=''}catch(e){adminDataError=e.message;console.warn(e)}}
function realAdminUsers(){return '<div class="row"><h1>Usuarios registrados</h1><button onclick="reloadAdminData()">Actualizar</button></div>'+ (adminDataError?'<p>'+esc(adminDataError)+'</p>':'')+'<div class="admin-list">'+Admin.users.map(u=>'<article class="glass admin-record"><h3>'+esc(u.name)+'</h3><p>'+esc(u.email||'Sin correo')+'</p><p>'+(u.admin?'Superadministrador · protegido':u.blocked?'Suspendido':'Activo')+' · '+State.folders.filter(f=>f.owner===u.id).length+' carpetas activas</p><p>Registro: '+esc(new Date(u.created).toLocaleString('es-MX'))+'</p><p>Último acceso: '+(u.last_sign_in?esc(new Date(u.last_sign_in).toLocaleString('es-MX')):'Sin acceso registrado')+'</p>'+(!u.admin&&u.id!==currentUser.id?'<button onclick="adminBlock(\''+u.id+'\')">'+(u.blocked?'Reactivar':'Suspender')+'</button>':'')+'</article>').join('')+'</div>'}
function realAdminLogs(){return '<div class="row"><h1>Registro de acciones</h1><button onclick="reloadAdminData()">Actualizar</button></div><div class="glass admin-record"><p>Últimas 100 acciones registradas en el servidor.</p>'+ (adminDataError?'<p>'+esc(adminDataError)+'</p>':'')+Admin.audit.map(a=>'<p>'+esc(new Date(a.created_at).toLocaleString('es-MX'))+' · '+esc(a.action.replace('fugaz_folders','carpeta').replace('fugaz_files','archivo'))+'<br>Administrador: '+esc(Admin.users.find(u=>u.id===a.actor_id)?.name||a.actor_id)+'<br>Referencia: '+esc(a.subject_id||'')+'</p>').join('')+(Admin.audit.length?'':'<p>Sin acciones registradas.</p>')+'</div>'}
async function reloadAdminData(){await loadAdminData();render()}
function realAdminBlock(id){const u=Admin.users.find(x=>x.id===id);if(!u||u.admin||id===currentUser.id)return;const blocked=!u.blocked;if(!confirm((blocked?'¿Suspender a ':'¿Reactivar a ')+u.name+'?'))return;action(async()=>{checked(await db.rpc('fugaz_admin_suspend',{target:id,blocked}));await refresh();toast(blocked?'Cuenta suspendida':'Cuenta reactivada')})}

/* V10.5: renew signed media URLs without counting another opening. */
let mediaSession=null,mediaRenewal=null,mediaModal=null,mediaLastError=0;
const mediaEndpoint='https://lkachsgimvoepthfkcfq.supabase.co/functions/v1/fugaz-public';
function mediaFolder(){return publicToken?State.folders.find(f=>f.token===publicToken):findFolder(previewId||State.folder)}
async function retryPublicImage(button){
 const holder=button.parentElement,img=holder?.nextElementSibling;
 const f=img&&findFolder(img.dataset.mediaFolder);
 if(!f||!img)return;
 button.disabled=true;holder.querySelector('span').textContent='Cargando imagen…';
 try{
  if(!await renewMedia(f))throw Error('Archivo no disponible');
  const x=findFolder(f.id)?.files.find(a=>a.id===img.dataset.mediaFile);
  if(!x?.url||!img.isConnected)throw Error('Archivo no disponible');
  delete img.dataset.mediaRetried;button.hidden=true;img.src=x.url;
 }catch(e){holder.querySelector('span').textContent='No se pudo cargar la imagen';console.warn(e)}
 finally{button.disabled=false}
}
function expireMediaFolder(id){if(publicToken&&typeof publicLoadState!=='undefined')publicLoadState='unavailable';State.folders=State.folders.filter(f=>f.id!==id);if(State.folder===id)State.folder=null;if(previewId===id)previewId=null;if(mediaModal?.fid===id){mediaModal=null;if(modal.open)modal.close();modal.innerHTML=''}render()}
function updateMediaElements(f){
 for(const el of document.querySelectorAll('[data-media-file]')){
  if(el.dataset.mediaFolder!==f.id)continue;
  const x=f.files.find(a=>a.id===el.dataset.mediaFile);
  if(!x?.url){el.removeAttribute('href');continue}
  if(el.tagName==='A'){el.href=x.url}
  else if(el.tagName==='IMG'&&(!el.complete||!el.naturalWidth)){if(el.getAttribute('src')!==x.url)el.src=x.url}
 }
}
async function renewMedia(f,force=false){
 if(!f||f.expires<=Date.now()){if(f)expireMediaFolder(f.id);return false}
 if(!force&&f.files.every(x=>x.url&&Number(x.urlExpires)>Date.now()+45000))return true;
 if(mediaRenewal){await mediaRenewal;return !!findFolder(f.id)?.files.every(x=>x.url&&Number(x.urlExpires)>Date.now())}
 const task=(async()=>{
  if(publicToken){
   if(!mediaSession)throw Error('Sesión de acceso no disponible; vuelve a abrir el enlace.');
   const res=await fetch(mediaEndpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:publicToken,session:mediaSession})});
   if(res.status===404){expireMediaFolder(f.id);return false}
   if(!res.ok)throw Error(res.status===429?'Límite de renovaciones alcanzado.':'No fue posible renovar los archivos.');
   const d=await res.json();if(d.folder.id!==f.id)throw Error('Carpeta no disponible');
   const previous=f.files.map(x=>x.id).join(',');
   Object.assign(f,d.folder,{files:d.folder.files.map(x=>({...x,urlExpires:d.urlExpires}))});
   if(previous!==f.files.map(x=>x.id).join(',')&&!modal.open)render();
  }else{
   const row=checked(await db.from('fugaz_folders').select('id,expires_at,downloads,fugaz_files(id)').eq('id',f.id).maybeSingle());
   if(!row){expireMediaFolder(f.id);return false}
   f.expires=Date.parse(row.expires_at);f.downloads=row.downloads;
   if(f.expires<=Date.now()){expireMediaFolder(f.id);return false}
   const ids=new Set(row.fugaz_files.map(x=>x.id));f.files=f.files.filter(x=>ids.has(x.id));
   const ttl=Math.min(300,Math.floor((f.expires-Date.now())/1000));if(ttl<1)return false;
   await Promise.all(f.files.map(async x=>{const a=await bucket.createSignedUrl(x.path,ttl);x.url=a.data?.signedUrl||'';x.urlExpires=Date.now()+ttl*1000}));
  }
  updateMediaElements(f);return true;
 })();mediaRenewal=task;try{return await task}finally{if(mediaRenewal===task)mediaRenewal=null}
}
async function mediaHeartbeat(){
 if(mediaModal){const f=findFolder(mediaModal.fid);if(!f||f.expires<=Date.now()){mediaModal=null;if(modal.open)modal.close();modal.innerHTML=''}}
 if(document.hidden||busy||Date.now()-mediaLastError<15000)return;
 const f=mediaFolder();if(!f)return;
 try{await renewMedia(f)}catch(e){mediaLastError=Date.now();console.warn(e)}
}
function startMediaRenewal(){
 setInterval(mediaHeartbeat,10000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)mediaHeartbeat()});
 window.addEventListener('focus',mediaHeartbeat);
 modal.addEventListener('close',()=>{mediaModal=null;modal.querySelectorAll('video').forEach(v=>{v.pause();v.removeAttribute('src');v.load()})});
 document.addEventListener('error',async e=>{
  const el=e.target;if(!el?.dataset?.mediaFile||!['IMG','VIDEO'].includes(el.tagName)||Date.now()-mediaLastError<15000)return;
  const f=findFolder(el.dataset.mediaFolder);if(!f)return;
  if(el.dataset.mediaRetried==='yes')return;el.dataset.mediaRetried='yes';
  try{const old=el.currentTime||0,playing=el.tagName==='VIDEO'&&!el.paused;await renewMedia(f,true);const x=findFolder(f.id)?.files.find(a=>a.id===el.dataset.mediaFile);if(!x?.url||!el.isConnected)return;
   if(el.tagName==='VIDEO'){el.addEventListener('loadedmetadata',()=>{try{el.currentTime=old}catch{}if(playing)el.play().catch(()=>{})},{once:true});el.src=x.url}
   else el.src=x.url;
  }catch(err){mediaLastError=Date.now();console.warn(err)}
 },true);
 document.addEventListener('click',async e=>{
  const el=e.target.closest?.('a[data-media-file]');if(!el)return;
  const f=findFolder(el.dataset.mediaFolder),x=f?.files.find(a=>a.id===el.dataset.mediaFile);
  if(!f||!x||f.expires<=Date.now()){e.preventDefault();return}
  if(x.url&&x.urlExpires>Date.now()+10000)return;
  if(el.dataset.fugazRetry==='1'){e.preventDefault();toast('El enlace está por vencer.');return}
  e.preventDefault();try{await renewMedia(f);const fresh=findFolder(f.id)?.files.find(a=>a.id===x.id);if(!fresh?.url)throw Error('Archivo no disponible');if(el.isConnected){el.href=fresh.url;el.dataset.fugazRetry='1';try{el.click()}finally{delete el.dataset.fugazRetry}}}catch(err){failure(err)}
 });
}
async function openFreshMedia(id,xid){
 const f=findFolder(id);if(!f)return;
 try{if(!await renewMedia(f))return;const current=findFolder(id),x=current?.files.find(a=>a.id===xid);if(!x?.url)throw Error('Archivo no disponible');
 const attrs=' data-media-folder="'+esc(id)+'" data-media-file="'+esc(xid)+'"';
 mediaModal={fid:id,xid};
 show('<h2>'+esc(x.name)+'</h2>'+(x.type==='image'?'<img style="width:100%;max-height:70vh;object-fit:contain" src="'+esc(x.url)+'" alt="'+esc(x.name)+'"'+attrs+'>':x.type==='video'?'<video style="width:100%" controls '+(current.downloads?'':'controlsList="nodownload"')+' src="'+esc(x.url)+'"'+attrs+'></video>':'<a href="'+esc(x.url)+'" target="_blank" rel="noopener"'+attrs+'>Abrir documento</a>'));
 }catch(e){failure(e)}
}
viewFile=openFreshMedia;

/* V10.7 — account-private preferences, saved per field. */
async function loadPreferences(){
 if(!currentUser||publicToken)return;
 try{
  const row=checked(await db.from('fugaz_preferences').select('display_name,notifications,dark').eq('user_id',currentUser.id).maybeSingle());
  if(row){State.prefs.name=row.display_name||State.prefs.name;State.prefs.notifications=row.notifications;State.prefs.dark=row.dark}
  if(typeof Admin==='undefined')document.body.classList.toggle('dark',State.prefs.dark);
 }catch(e){console.warn('Preferences',e);toast('No se pudieron cargar tus preferencias.')}
}
let preferenceQueue=Promise.resolve();
function savePreference(key,value){
 if(!currentUser||publicToken)return;
 if(key==='name'){value=String(value).trim();if(!value||value.length>80){toast('Escribe un nombre de 1 a 80 caracteres.');render();return}}
 else if(!['notifications','dark'].includes(key)||typeof value!=='boolean')return;
 const next=value;
 preferenceQueue=preferenceQueue.then(async()=>{
  try{checked(await db.rpc('fugaz_save_preference',{pref:key,value:next}));State.prefs[key]=next;if(key==='dark'&&typeof Admin==='undefined')document.body.classList.toggle('dark',next);toast('Preferencia guardada')}
  catch(e){failure(e);if(!document.activeElement?.matches('input[type=text]'))render()}
 });
 return preferenceQueue;
}

/* V11: versioned legal acknowledgement after verified authentication. */
async function requireLegalAcceptance(){
 const version='2026-12-02-v1';
 const read=async()=>checked(await db.from('fugaz_legal_acceptance').select('version').eq('user_id',currentUser.id).eq('version',version).maybeSingle());
 if(await read())return;
 const gate=document.createElement('dialog');
 gate.setAttribute('aria-label','Términos y privacidad');
 gate.style.cssText='max-width:min(92vw,480px);padding:24px;border-radius:24px;color:inherit;background:#19172d;border:1px solid #aa99df';
 gate.innerHTML='<h2>Bienvenido a FugazImg</h2><p>Para continuar, consulta los documentos de la plataforma.</p><p><a href="terminos.html" target="_blank" rel="noopener" style="color:#d9caff">Términos de uso</a> · <a href="privacidad.html" target="_blank" rel="noopener" style="color:#d9caff">Aviso de privacidad</a></p><p><label><input type="checkbox" id="legalAck"> Acepto los términos y reconozco haber leído el aviso de privacidad.</label></p><p role="status" id="legalStatus"></p><button id="legalContinue" disabled>Continuar</button> <button id="legalExit">Cerrar sesión</button>';
 document.body.append(gate);gate.addEventListener('cancel',e=>e.preventDefault());gate.showModal();
 await new Promise(resolve=>{
 const ack=gate.querySelector('#legalAck'),btn=gate.querySelector('#legalContinue'),status=gate.querySelector('#legalStatus');
 ack.onchange=()=>{btn.disabled=!ack.checked};
 btn.onclick=async()=>{if(!ack.checked)return;btn.disabled=true;ack.disabled=true;try{const result=await db.from('fugaz_legal_acceptance').insert({version});if(result.error&&!(result.error.code==='23505'&&await read()))throw Error(result.error.message);gate.close();gate.remove();resolve()}catch(e){status.textContent='No se pudo registrar la aceptación. Intenta nuevamente.';ack.disabled=false;btn.disabled=!ack.checked}};
 gate.querySelector('#legalExit').onclick=async()=>{await db.auth.signOut();location.replace('login.html')};
 });
}

/* V11.2: upload format checks */
const allowedUploadTypes={"jpg":"image/jpeg","jpeg":"image/jpeg","png":"image/png","gif":"image/gif","webp":"image/webp","avif":"image/avif","heic":"image/heic","heif":"image/heif","mp4":"video/mp4","m4v":"video/mp4","mov":"video/quicktime","webm":"video/webm","pdf":"application/pdf","txt":"text/plain","csv":"text/csv","docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document","xlsx":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","pptx":"application/vnd.openxmlformats-officedocument.presentationml.presentation"};
function uploadSignature(ext,b){
 const at=(offset,...bytes)=>bytes.every((v,i)=>b[offset+i]===v);
 const ascii=(offset,str)=>at(offset,...Array.from(str,c=>c.charCodeAt(0)));
 if(at(0,77,90)||at(0,127,69,76,70))return false;
 switch(ext){
 case 'jpg':case 'jpeg':return at(0,255,216,255);
 case 'png':return at(0,137,80,78,71,13,10,26,10);
 case 'gif':return ascii(0,'GIF87a')||ascii(0,'GIF89a');
 case 'webp':return ascii(0,'RIFF')&&ascii(8,'WEBP');
 case 'avif':case 'heic':case 'heif':case 'mp4':case 'm4v':case 'mov':return ascii(4,'ftyp');
 case 'webm':return at(0,26,69,223,163);
 case 'pdf':return ascii(0,'%PDF-');
 case 'docx':case 'xlsx':case 'pptx':return at(0,80,75,3,4);
 case 'txt':case 'csv':return !b.includes(0)&&!/^\s*<(?:!doctype|html|script|svg)/i.test(new TextDecoder().decode(b));
 default:return false;
 }
}
async function validateUpload(file){
 const ext=file.name.includes('.')?file.name.split('.').pop().toLowerCase():'';
 const mime=Object.hasOwn(allowedUploadTypes,ext)?allowedUploadTypes[ext]:null;
 if(!mime||file.size===0||file.size>52428800)throw Error('Formato no permitido o archivo vacío o superior a 50 MiB.');
 const b=new Uint8Array(await file.slice(0,4096).arrayBuffer());
 if(!uploadSignature(ext,b))throw Error('El contenido no coincide con un formato admitido.');
 return mime;
}
