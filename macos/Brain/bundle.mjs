import { build } from 'esbuild';
import { readFileSync, writeFileSync, cpSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const out = process.argv[2];
const ext = '../../extension/';
for (const path of ['fonts', 'icons', 'style.css', 'fonts.css', 'branch-picker.css', 'share.css']) {
  cpSync(ext + path, out + '/' + path, {recursive:true});
}
cpSync('mac.css', out + '/mac.css');
for (const page of ['brain','share']) {
  const built = await build({
    entryPoints:[page + '.js'], write:false, bundle:true, format:'esm',
    target:'safari17', loader:{'.mcpb':'dataurl'}, charset:'utf8',
    plugins:[{name:'desktop-workspace',setup(ctx) {
      ctx.onResolve({filter:/^\.\/workspace\.js$/}, () => ({path:resolve('workspace.js')}));
    }}],
  });
  const source = built.outputFiles[0].text.replaceAll('</script', '<\\/script')
    .replaceAll('in this browser','on this Mac').replaceAll('browser storage','disk space');
  const js = `(async () => { "use strict"; try {
${source}
} catch (error) {
    await window.webkit.messageHandlers.kobo.postMessage({op:'fault',text:String(error),line:error.line || 0});
  } })();`;
  const hash = createHash('sha256').update(js).digest('base64');
  const csp = "default-src 'none'; script-src 'sha256-" + hash +
    "'; style-src 'unsafe-inline' file:; font-src file:; img-src file: data: blob:; connect-src data:; base-uri 'none'; form-action 'none'";
  const html = readFileSync(ext + page + '.html','utf8')
    .replace('<head>', '<head>\n<meta http-equiv="Content-Security-Policy" content="' + csp + '">')
    .replace('</head>', '<link rel="stylesheet" href="mac.css"></head>')
    .replace(/<script type="module" src="[^"]+"><\/script>/, () => '');
  writeFileSync(out + '/' + page + '.html',html.replace('</body>', () => '<script>' + js + '</script></body>'));
}
