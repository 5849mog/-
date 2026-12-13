// Run after a version bump. Static hosting needs no build step.
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url);
const file=path=>new URL(path,root);
export function pageForRelease(html){
 const {version}=JSON.parse(readFileSync(file('package.json'),'utf8'));
 const imports={};
 for(const name of readdirSync(file('src/')).sort()){
  if(!name.endsWith('.mjs'))continue;
  const key='./src/'+name;
  imports[key]=key+'?v='+version;
 }
 return html.replace(/<script type="importmap">[^]*?<\/script>/,
  '<script type="importmap">\n'+JSON.stringify({imports},null,2)+'\n</script>')
  .replace(/(\.\/styles\.css|\.\/src\/app\.mjs)\?v=[\d.]+/g,'$1?v='+version)
  .replace(/(Ricochet Lab　·　v)[\d.]+/,'$1'+version);
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const html=file('index.html');
 writeFileSync(html,pageForRelease(readFileSync(html,'utf8')));
}
