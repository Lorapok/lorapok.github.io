import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const code = readFileSync(new URL('../public/consent.js', import.meta.url), 'utf8');
function visit(saved, hostname = 'lorapok.tech') {
  let value = saved && JSON.stringify(saved);
  let reloads = 0;
  const loaded = [];
  const elements = new Map();
  const events = [];
  const document = {readyState:'complete', getElementById:id=>elements.get(id),
    dispatchEvent:e=>events.push(e.type), createElement:()=>element(),
    body:{appendChild:n=>elements.set(n.id,n)}, head:{appendChild:n=>loaded.push(n.src)}};
  function element() {
    return {handlers:{}, attrs:{}, children:new Map(), checked:false, hidden:true,
      addEventListener(k,f){this.handlers[k]=f},
      setAttribute(k,v){this.attrs[k]=v},
      querySelector(k){if(!this.children.has(k))this.children.set(k,element()); return this.children.get(k)},
      focus(){document.activeElement=this}, isConnected:true,
      contains(n){return [...this.children.values()].includes(n)},
      remove(){elements.delete(this.id); this.isConnected=false}};
  }
  const window = {location:{hostname,reload:()=>reloads++},setTimeout:f=>f()};
  const localStorage = {getItem:()=>value,setItem:(_k,v)=>{value=v}};
  vm.runInNewContext(code, {window,document,localStorage,CustomEvent:class{constructor(type){this.type=type}}});
  const get = id => elements.get(id);
  const action = name => get('lp-consent-banner').querySelector(`[data-consent="${name}"]`);
  return {loaded, get, action, events, window, choice:()=>value&&JSON.parse(value),reloads:()=>reloads};
}

test('fresh visitor sees equal-style choices and no optional tags before deciding',()=>{
  const v=visit();
  assert.match(v.get('lp-consent-banner').innerHTML,/class="lp-consent-btn" data-consent="accept"/);
  assert.match(v.get('lp-consent-banner').innerHTML,/class="lp-consent-btn" data-consent="decline"/);
  assert.equal(v.loaded.length,0);
  v.action('decline').handlers.click();
  assert.equal(v.choice().marketing,false);
  assert.equal(v.loaded.length,0);
  assert.ok(v.get('lp-consent-preferences'));
});

test('customize starts unchecked and can save an explicit optional choice',()=>{
  const v=visit();
  v.action('customize').handlers.click();
  assert.equal(v.action('customize').attrs['aria-expanded'],'true');
  assert.equal(v.action('optional').checked,false);
  v.action('optional').checked=true;
  v.action('save').handlers.click();
  assert.equal(v.choice().marketing,true);
  assert.equal(v.loaded.length,2);
  assert.ok(v.loaded.some(s=>s.includes('/adsbygoogle.js')));
});

test('saved consent remains editable, and withdrawal reloads without optional tags',()=>{
  const v=visit({version:'2026-11-18',marketing:true});
  assert.equal(v.loaded.length,2);
  v.get('lp-consent-preferences').handlers.click();
  v.action('customize').handlers.click();
  assert.equal(v.action('optional').checked,true);
  v.action('optional').checked=false;
  v.action('save').handlers.click();
  assert.equal(v.reloads(),1);
  assert.ok(v.events.includes('lp:consent-withdrawn'));
  assert.equal(visit(v.choice()).loaded.length,0);
});

test('optional tags stay off on a non-production hostname',()=>{
  const v=visit(undefined,'localhost');
  v.action('accept').handlers.click();
  assert.equal(v.loaded.length,0);
});
