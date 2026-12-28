import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=(file)=>readFileSync(new URL(file,import.meta.url),'utf8');

test('Privacy Studio isolated page denies connections, form submission and embeds',()=>{
  const html=read('./privacy.html');
  assert.match(html,/connect-src 'none'/);
  assert.match(html,/form-action 'none'/);
  assert.match(html,/object-src 'none'/);
  assert.match(html,/default-src 'none'/);
  assert.doesNotMatch(html,/https?:\/\//);
  assert.match(read('./index.html'),/href="privacy.html" target="_blank" rel="noopener noreferrer"/);
});
test('all Studio modules cached offline by scoped service worker',()=>{
  const sw=read('./service-worker.js');
  const files=['privacy.html', ...['shell','files','aliases','audit','hash','academy'].flatMap(x=>['js','css'].map(ext=>'privacy-'+x+'.'+ext))];
  for(const name of files){assert.ok(sw.includes("'./"+name+"'"),name);assert.ok(read('./'+name).length>0);}
  assert.match(sw,/self\.registration\.scope/);
});
