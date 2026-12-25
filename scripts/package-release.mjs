import assert from 'node:assert/strict';
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root=resolve('release'),plugin=resolve(root,'inkflow'),manifest=JSON.parse(await readFile(resolve(plugin,'manifest.json'),'utf8')),pkg=JSON.parse(await readFile('package.json','utf8')),versions=JSON.parse(await readFile('versions.json','utf8'));
assert.equal(manifest.version,pkg.version);
assert.equal(versions[manifest.version],manifest.minAppVersion,`versions.json entry for ${manifest.version} must match manifest.minAppVersion (${manifest.minAppVersion})`);
const allowed=new Set(['main.js','manifest.json','styles.css','LICENSE','THIRD_PARTY_NOTICES.md','licenses','cmaps','standard_fonts','wasm']);
for(const entry of await readdir(plugin)){assert.ok(allowed.has(entry),`Unexpected release file: ${entry}`);}
for(const required of allowed){const info=await stat(resolve(plugin,required));assert.ok(info.isDirectory()?(await readdir(resolve(plugin,required))).length>0:info.size>0,`Empty release entry: ${required}`);}
const archive=execFileSync('zip',['-qr','-','inkflow'],{cwd:root,maxBuffer:64*1024*1024});await writeFile(resolve(root,'inkflow.zip'),archive);
execFileSync('unzip',['-tq',resolve(root,'inkflow.zip')],{stdio:'pipe'});
const entries=execFileSync('unzip',['-Z1',resolve(root,'inkflow.zip')],{encoding:'utf8'}).trim().split('\n');
for(const name of ['main.js','manifest.json','styles.css','LICENSE','THIRD_PARTY_NOTICES.md'])assert.ok(entries.includes(`inkflow/${name}`));
for(const dir of ['cmaps','standard_fonts','wasm','licenses'])assert.ok(entries.some(path=>path.startsWith(`inkflow/${dir}/`)&&!path.endsWith('/')));
const sums=[];for(const path of ['inkflow.zip','inkflow/main.js','inkflow/manifest.json','inkflow/styles.css'])sums.push(`${createHash('sha256').update(await readFile(resolve(root,path))).digest('hex')}  ${path.replace('inkflow/','')}`);
await writeFile(resolve(root,'SHA256SUMS.txt'),sums.join('\n')+'\n');
console.log(`InkFlow ${manifest.version}: ${entries.length} ZIP entries, ${(archive.length/1024/1024).toFixed(2)} MB, archive integrity checked.`);
