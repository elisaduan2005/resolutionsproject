import { cpSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = mkdtempSync(join(tmpdir(),'resolve-extension-'));
const output = new URL('./dist/',import.meta.url);
mkdirSync(output,{recursive:true});
copyFileSync(new URL('./extension-icon.png',import.meta.url),join(dir,'icon.png'));
copyFileSync(new URL('./extension-worker.js',import.meta.url),join(dir,'extension-worker.js'));
cpSync(new URL('./public/google/',import.meta.url),join(dir,'google'),{recursive:true});
const manifest = {
  icons:{128:'icon.png'},
  manifest_version:3, name:'Resolve — Daily check-in', version:'1.2.0',
  background:{service_worker:'extension-worker.js'},
  externally_connectable:{matches:['https://resolutionsproject.onrender.com/*']},
  description:'Check off today’s resolutions and see your friends’ progress on a scenic new tab.',
  chrome_url_overrides:{newtab:'start.html'},
  host_permissions:['https://resolutionsproject.onrender.com/*'],
};
writeFileSync(join(dir,'manifest.json'),JSON.stringify(manifest,null,2));
for (const name of ['start.html','start.js','start.css','flowers.js','schedule.js','alpine.jpg','coast.jpg','lake.jpg','village.jpg','cabin.jpg','tulips.jpg','meadow.jpg','city.jpg','forest.jpg','flowers.jpg','beach.jpg','paris.jpg','favicon.png','dm.woff2','DM-Sans-LICENSE.txt']) {
  copyFileSync(new URL('./public/'+name,import.meta.url),join(dir,name));
}
writeFileSync(join(dir,'style.css'),readFileSync(new URL('./public/style.css',import.meta.url),'utf8').replace(/^@import .*\n/,''));
execFileSync('zip',['-q','-r','../'+dir.split('/').pop()+'.zip','.'],{cwd:dir});
copyFileSync(dir+'.zip',new URL('resolve-'+manifest.version+'.zip',output));
console.log('Unpacked:',dir);
