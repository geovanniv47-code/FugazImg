const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const backend = fs.readFileSync('js/backend.js', 'utf8');
const boot = backend.slice(backend.indexOf('async function bootBackend()'), backend.indexOf('\nlet visitStats='));
const ui = fs.readFileSync('js/usuario/interfaz.js', 'utf8');
const card = ui.slice(ui.indexOf('function fileCard('), ui.indexOf('function viewFile('));

async function check(response) {
  let requests=0, renewals=0, renders=0;
  const context = {
    backendInit(){}, publicToken:'token', publicLoadState:'loading', State:{folders:[]},
    mediaEndpoint:'https://example.test', mediaSession:null,
    fetch:async()=>{requests++;if(response instanceof Error)throw response;return response},
    AbortController, setTimeout, clearTimeout,
    render(){renders++}, startMediaRenewal(){renewals++}, console:{warn(){}}
  };
  vm.createContext(context);
  vm.runInContext(boot,context);
  await context.bootBackend();
  return {context,requests,renewals,renders};
}
(async()=>{
  for(const response of [new Error('offline'),{ok:false,status:404},{ok:false,status:503}]) {
    const r=await check(response);
    assert.equal(r.context.publicLoadState,'unavailable');
    assert.equal(r.requests,1); // Initial request may have counted a visit.
    assert.equal(r.renewals,0);
    assert.equal(r.renders,1);
  }
  const r=await check({ok:true,json:async()=>({session:'sid',urlExpires:100,folder:{id:'f',files:[]}})});
  assert.equal(r.context.publicLoadState,'ready');
  assert.equal(r.requests,1);
  assert.equal(r.renewals,1);
  const c={esc:String,mockImage:()=>'',State:{selected:new Set()}};
  vm.createContext(c);vm.runInContext(card,c);
  const f={id:'folder',downloads:true},x={id:'photo',type:'image',name:'x',size:1,url:'original'};
  assert.match(c.fileCard(f,x,true,0),/loading=\"eager\" fetchpriority=\"high\" decoding=\"async\"/);
  assert.match(c.fileCard(f,x,true,3),/loading=\"lazy\" fetchpriority=\"auto\" decoding=\"async\"/);
  assert.match(c.fileCard(f,x,true,0),/role=\"status\"/);
  assert.match(c.fileCard(f,x,true,0),/href=\"original\"/);
  const page = ui.slice(ui.indexOf("let publicLoadState='loading';function publicPage("),ui.indexOf('function render()'));
  const pageContext={publicToken:'token',previewId:null,brand:()=>''};
  vm.createContext(pageContext);vm.runInContext(page,pageContext);
  assert.match(vm.runInContext('publicPage(null)',pageContext),/Cargando galería/);
  vm.runInContext("publicLoadState='unavailable'",pageContext);
  const unavailable=vm.runInContext('publicPage(null)',pageContext);
  assert.match(unavailable,/No pudimos verificar/);
  assert.doesNotMatch(unavailable,/expiró/);
  let renewed=0;
  const image={dataset:{mediaFolder:'folder',mediaFile:'photo',mediaRetried:'yes'},isConnected:true};
  const label={textContent:''}, holder={nextElementSibling:image,querySelector:()=>label};
  const button={parentElement:holder,disabled:false,hidden:false};
  const retryCode=backend.slice(backend.indexOf('async function retryPublicImage('),backend.indexOf('function expireMediaFolder('));
  const retryContext={
    findFolder:()=>({id:'folder',files:[{id:'photo',url:'fresh'}]}),
    renewMedia:async()=>{renewed++;return true}, console
  };
  vm.createContext(retryContext);vm.runInContext(retryCode,retryContext);
  await retryContext.retryPublicImage(button);
  assert.equal(renewed,1);
  assert.equal(image.src,'fresh');
  assert.equal(image.dataset.mediaRetried,undefined);
  assert.equal(button.disabled,false);
  console.log('Galería: estados, apertura única, prioridad y enlaces originales correctos (simulado).');
})().catch(e=>{console.error(e);process.exitCode=1});
