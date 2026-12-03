// FugazImg: estado (usuario). Se conserva el orden original de ejecución.
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const State={page:'Inicio',folder:null,filter:'Todas',query:'',selected:new Set(),prefs:{name:'Invitado',notifications:true,dark:false},folders:[],events:[],expired:new Set()};
const now=Date.now();const sample=(n,type)=>Array.from({length:n},(_,i)=>({id:uid(),type,name:`${type==='image'?'Foto':type==='video'?'Video':'Documento'} ${i+1}.${type==='image'?'svg':type==='video'?'mp4':'txt'}`,size:type==='video'?8200000:240000, mock:true,index:i}));
State.folders=[{id:'viaje',name:'Recuerdos de viaje',created:now-3600000,expires:now+19*3600000,token:'demo-viaje',views:128,downloads:true,files:[...sample(10,'image'),...sample(3,'video'),...sample(2,'document')]},{id:'momentos',name:'Momentos especiales',created:now-3600000,expires:now+7*3600000,token:'demo-momentos',views:46,downloads:false,files:sample(6,'image')},{id:'personal',name:'Mi carpeta personal',created:now-3600000,expires:now+2*3600000,token:null,views:0,downloads:true,files:[]}];
const findFolder=id=>State.folders.find(f=>f.id===id);const publicToken=new URLSearchParams(location.search).get('share');

