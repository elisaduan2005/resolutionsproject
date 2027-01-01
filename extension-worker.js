const origin = 'https://resolutionsproject.onrender.com';

chrome.runtime.onInstalled.addListener(({reason}) => {
  if (reason === 'install') chrome.tabs.create({url: origin + '/?setup=chrome'});
});

chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  if (sender.origin === origin && message?.type === 'resolve-installed') reply(true);
});
