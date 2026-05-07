// Background service worker — handles download requests

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'downloadGifs') {
    const urls = message.urls || [];
    let completed = 0;
    let failed = 0;

    if (urls.length === 0) {
      sendResponse({ completed: 0, failed: 0 });
      return;
    }

    urls.forEach((url, index) => {
      // Extract a filename from the URL
      let filename;
      try {
        const pathname = new URL(url).pathname;
        filename = pathname.split('/').pop() || `gif_${index + 1}.gif`;
      } catch {
        filename = `gif_${index + 1}.gif`;
      }

      // Ensure .gif extension
      if (!filename.toLowerCase().endsWith('.gif')) {
        filename += '.gif';
      }

      chrome.downloads.download(
        {
          url: url,
          filename: `GIF_Grabber/${filename}`,
          conflictAction: 'uniquify',
        },
        (downloadId) => {
          if (chrome.runtime.lastError || !downloadId) {
            failed++;
          } else {
            completed++;
          }

          // When all downloads are resolved, respond
          if (completed + failed === urls.length) {
            sendResponse({ completed, failed });
          }
        }
      );
    });

    return true; // keep channel open for async response
  }
});
