// Read-only gate. No fetch, no provider call, no deployment, no secret access.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const root=fileURLToPath(new URL("../../",import.meta.url));
const manifest=JSON.parse(readFileSync(new URL("./release-baseline.json",import.meta.url),"utf8"));
const patterns=manifest.protectedPatterns.map(p=>new RegExp(p));
const protectedPath=p=>patterns.some(re=>re.test(p));
const rows=execFileSync("git",["ls-tree","-r","-z","--full-tree","HEAD"],{cwd:root,encoding:"utf8"}).split("\0").filter(Boolean);
const actual=new Map(), sources=[];
for(const row of rows){
  const m=/^([0-7]+) ([a-z]+) ([0-9a-f]{40,64})\t([\s\S]+)$/.exec(row);
  assert.ok(m,"Unreadable tracked tree entry");
  const [,mode,type,sha,path]=m;
  if(protectedPath(path)){
    assert.equal(type,"blob","Unexpected protected tree type: "+path);
    actual.set(path,mode+":"+sha);
  }
  if(/^src\/.*\.[cm]?[jt]sx?$/.test(path)&&!path.startsWith("src/test/")&&!/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path))sources.push(path);
}
const expected=new Map(Object.entries(manifest.blobs));
const all=[...new Set([...expected.keys(),...actual.keys()])].sort();
for(const path of all)assert.equal(actual.get(path),expected.get(path),"Protected release path changed: "+path);
console.log("PASS: "+expected.size+" protected release blobs unchanged against "+manifest.baselineCommit);
// Scan production source only. The prototypes and their privileged local
// fixture clients must not become an app runtime dependency.
for(const path of sources){
  const source=readFileSync(root+path,"utf8");
  assert.ok(!/\bmg_doc_lab\b|\bmg_document_bridge\b|mg-documents-lab|mg-bridge-originals|(?:from\s*|import\s*\(\s*|import\s*)["'][^"'\n]*(?:experiments\/|document-storage-v2\/|document-library-v2\/)/.test(source),"Laboratory reference in runtime source: "+path);
}
console.log("PASS: "+sources.length+" runtime source files checked for laboratory imports or schema identifiers");
