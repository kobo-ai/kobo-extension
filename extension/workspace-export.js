// Service workers cannot create blob URLs. Keep this URL alive until the download finishes.
const channel = new BroadcastChannel('kobo-workspace-export');
channel.onmessage = ({ data }) => {
  if (data instanceof Blob) channel.postMessage(URL.createObjectURL(data));
};
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id === chrome.runtime.id && message.type === 'kobo.workspaceReady') reply(true);
});
