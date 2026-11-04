import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('hosted guard blocks controller endpoints before fetch/XHR/WebSocket/EventSource dispatch',async()=>{
  let sent=0; const badge={textContent:'',setAttribute(){},style:{}};
  const window={fetch:async()=>{sent++;return 'asset';}};
  class XHR {open(){sent++;}}
  class Socket {constructor(){sent++;}}
  window.WebSocket=Socket; window.EventSource=Socket;
  const document={getElementById:()=>badge,createElement:()=>badge,body:{append(){}},addEventListener:(name,callback)=>callback()};
  vm.runInNewContext(readFileSync(new URL('./mock-network-guard.js',import.meta.url),'utf8'),{window,XMLHttpRequest:XHR,document,URL,location:{href:'https://mock.invalid/'}});
  for (const path of ['/rr_connect','/rr_status?type=2','/machine/status','https://controller.invalid/machine/code']) {
    await assert.rejects(window.fetch(path)); assert.throws(()=>new XHR().open('GET',path));
    assert.throws(()=>new window.WebSocket(path)); assert.throws(()=>new window.EventSource(path));
  }
  assert.equal(sent,0); assert.match(badge.textContent,/16$/);
  assert.equal(await window.fetch('/js/app.js'),'asset'); assert.equal(sent,1);
});
