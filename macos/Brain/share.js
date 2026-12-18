import { ready, native, env } from './bridge.js';
import '../../extension/share.js';
const back = document.querySelector('#brand a');
back.setAttribute('title','Back to Brain');
const returnButton = document.createElement('a');
returnButton.href = 'brain.html#brain';
returnButton.className = 'back-brain';
returnButton.textContent = '← Brain';
back.after(returnButton);
ready(async () => {
  if (document.querySelector('dialog[open]')) throw Error('Finish this preview or close the dialog first.');
  return 'brain';
});

if (env.test) {
  document.querySelector('.dots input').click();
  document.querySelector('dialog footer .primary').click();
  document.querySelector('dialog footer .primary').click();
  if (document.querySelector('#export-branch').hidden) throw Error('Share preview');
  document.querySelector('#export-branch').click();
  document.querySelector('dialog footer .primary').click();
}
