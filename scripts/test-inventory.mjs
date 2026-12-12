import fs from 'node:fs';
import path from 'node:path';

export function discoverTestSuites(root=process.cwd()) {
  /** @type {{node:string[],vitest:string[],ui:string[],emulator:string[]}} */
  const result={node:[],vitest:[],ui:[],emulator:[]};
  function visit(relative) {
    for(const entry of fs.readdirSync(path.join(root,relative),{withFileTypes:true})) {
      const name=path.posix.join(relative,entry.name);
      if(entry.isDirectory()){visit(name);continue;}
      if(!/\.test\.[cm]?[jt]sx?$/.test(name))continue;
      // Preserve retired POS acceptance tests in source, but exclude them from PBOS Intelligence & Growth CI.
      if(name === 'tests/ui/canonical-pos.test.tsx')continue;
      const source=fs.readFileSync(path.join(root,name),'utf8');
      const vitest=/\bfrom\s*['"]vitest['"]/.test(source);
      if(name.startsWith('tests/ui/')) {
        if(!vitest)throw new Error(`UI test has no supported runner: ${name}`);
        result.ui.push(name);
      }else if(name.startsWith('tests/emulator/'))result.emulator.push(name);
      else if(vitest)result.vitest.push(name);
      else result.node.push(name);
    }
  }
  visit('tests');
  for(const group of Object.values(result))group.sort();
  return result;
}
