import { mkdirSync, copyFileSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = mkdtempSync(join(tmpdir(),'resolve-extension-'));
const output = new URL('./dist/',import.meta.url);
mkdirSync(output,{recursive:true});
const manifest = {
  manifest_version:3, name:'Resolve — Daily check-in', version:'1.0.0',
  description:'Check off today’s resolutions and see your friends’ progress on a scenic new tab.',
  chrome_url_overrides:{newtab:'start.html'},
  host_permissions:['https://resolutionsproject.onrender.com/*'],
};
writeFileSync(join(dir,'manifest.json'),JSON.stringify(manifest,null,2));
for (const name of ['start.html','start.js','start.css','flowers.js','schedule.js','alpine.jpg','coast.jpg','lake.jpg','village.jpg','cabin.jpg','tulips.jpg','aurora.jpg','city.jpg','forest.jpg','flowers.jpg','beach.jpg','paris.jpg','favicon.png','dm.woff2','DM-Sans-LICENSE.txt']) {
  copyFileSync(new URL('./public/'+name,import.meta.url),join(dir,name));
}
writeFileSync(join(dir,'style.css'),readFileSync(new URL('./public/style.css',import.meta.url),'utf8').replace(/^@import .*\n/,''));
execFileSync('zip',['-q','-r','../'+dir.split('/').pop()+'.zip','.'],{cwd:dir});
copyFileSync(dir+'.zip',new URL('resolve.zip',output));
console.log('Unpacked:',dir);
