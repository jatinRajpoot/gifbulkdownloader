(() => {
  // DOM refs
  const btnScan = document.getElementById('btn-scan');
  const btnSelectAll = document.getElementById('btn-select-all');
  const btnDownload = document.getElementById('btn-download');
  const gifGrid = document.getElementById('gif-grid');
  const emptyState = document.getElementById('empty-state');
  const loadingState = document.getElementById('loading');
  const statusBar = document.getElementById('status');
  const gifCount = document.getElementById('gif-count');
  const progressBar = document.getElementById('progress-bar');
  const progressLabel = document.getElementById('progress-label');
  const progressPercent = document.getElementById('progress-percent');
  const progressFill = document.getElementById('progress-fill');

  let gifs = [];           // array of GIF URLs
  let selected = new Set(); // indices of selected GIFs
  let isDownloading = false;

  // ─── Helpers ───
  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }

  function showStatus(message, type = 'info') {
    statusBar.textContent = message;
    statusBar.className = `status ${type}`;
    show(statusBar);
    setTimeout(() => hide(statusBar), 4000);
  }

  function setProgress(percent, label) {
    progressFill.style.width = `${percent}%`;
    progressPercent.textContent = `${Math.round(percent)}%`;
    if (label) progressLabel.textContent = label;
  }

  function updateBadge(count) {
    gifCount.textContent = count;
    gifCount.classList.remove('pop');
    void gifCount.offsetWidth;
    gifCount.classList.add('pop');
  }

  function updateDownloadBtn() {
    const count = selected.size;
    btnDownload.disabled = count === 0 || isDownloading;
    const textNode = btnDownload.querySelector('svg').nextSibling;
    textNode.textContent = count > 0 ? ` Download (${count})` : ' Download';
  }

  function updateSelectAllBtn() {
    if (gifs.length === 0) {
      btnSelectAll.disabled = true;
      btnSelectAll.textContent = 'Select All';
      return;
    }
    btnSelectAll.disabled = false;
    btnSelectAll.textContent =
      selected.size === gifs.length ? 'Deselect All' : 'Select All';
  }

  // ─── Render Grid ───
  function renderGrid() {
    gifGrid.innerHTML = '';

    if (gifs.length === 0) {
      hide(gifGrid);
      show(emptyState);
      emptyState.querySelector('p').innerHTML = 'No GIFs found on this page';
      return;
    }

    hide(emptyState);
    show(gifGrid);

    gifs.forEach((url, index) => {
      const card = document.createElement('div');
      card.className = 'gif-card';
      card.dataset.index = index;

      const img = document.createElement('img');
      img.src = url;
      img.alt = 'GIF';
      img.loading = 'lazy';
      img.onerror = () => {
        img.classList.add('broken');
        card.classList.add('broken-img');
      };

      const check = document.createElement('div');
      check.className = 'check';
      check.innerHTML = `<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>`;

      // Single download button — downloads the one GIF directly (no zip)
      const dlBtn = document.createElement('button');
      dlBtn.className = 'btn-dl';
      dlBtn.title = 'Download this GIF';
      dlBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
      dlBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        downloadSingleGif(url);
      });

      card.addEventListener('click', () => {
        if (isDownloading) return;
        if (selected.has(index)) {
          selected.delete(index);
          card.classList.remove('selected');
        } else {
          selected.add(index);
          card.classList.add('selected');
        }
        updateDownloadBtn();
        updateSelectAllBtn();
      });

      card.appendChild(img);
      card.appendChild(check);
      card.appendChild(dlBtn);
      gifGrid.appendChild(card);
    });
  }

  // ─── Scan ───
  btnScan.addEventListener('click', async () => {
    gifs = [];
    selected.clear();
    hide(gifGrid);
    hide(emptyState);
    hide(statusBar);
    hide(progressBar);
    show(loadingState);
    updateBadge(0);
    updateDownloadBtn();
    updateSelectAllBtn();

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['content.js'],
        });
      } catch {}

      chrome.tabs.sendMessage(tab.id, { action: 'scanGifs' }, (response) => {
        hide(loadingState);

        if (chrome.runtime.lastError || !response) {
          show(emptyState);
          emptyState.querySelector('p').innerHTML =
            'Cannot scan this page.<br><span style="font-size:0.75rem">Try a regular web page.</span>';
          return;
        }

        gifs = response.gifs || [];
        updateBadge(gifs.length);
        renderGrid();
        updateSelectAllBtn();

        if (gifs.length > 0) {
          showStatus(`Found ${gifs.length} GIF${gifs.length > 1 ? 's' : ''}`, 'success');
        }
      });
    } catch {
      hide(loadingState);
      show(emptyState);
      showStatus('Failed to scan page', 'error');
    }
  });

  // ─── Select All / Deselect All ───
  btnSelectAll.addEventListener('click', () => {
    if (isDownloading) return;
    const allSelected = selected.size === gifs.length;

    document.querySelectorAll('.gif-card').forEach((card, i) => {
      if (allSelected) {
        card.classList.remove('selected');
        selected.delete(i);
      } else {
        card.classList.add('selected');
        selected.add(i);
      }
    });

    updateDownloadBtn();
    updateSelectAllBtn();
  });

  // ─── Download Button (ZIP) ───
  btnDownload.addEventListener('click', () => {
    const urls = [...selected].map((i) => gifs[i]);
    if (urls.length === 0 || isDownloading) return;
    downloadAsZip(urls);
  });

  // ─── Single GIF download (direct, no zip) ───
  function downloadSingleGif(url) {
    chrome.runtime.sendMessage({ action: 'downloadGifs', urls: [url] }, (response) => {
      if (chrome.runtime.lastError || !response) {
        showStatus('Download failed', 'error');
        return;
      }
      showStatus('GIF downloaded!', 'success');
    });
  }

  // ─── Bulk download as ZIP ───
  function setDownloadLoading(label) {
    // Add spinner element inside button
    let spinner = btnDownload.querySelector('.btn-spinner');
    if (!spinner) {
      spinner = document.createElement('span');
      spinner.className = 'btn-spinner';
      btnDownload.insertBefore(spinner, btnDownload.firstChild);
    }
    btnDownload.classList.add('btn-loading');
    btnDownload.disabled = false; // keep it visible (pointer-events: none handles interaction)
    const textNode = btnDownload.querySelector('svg')?.nextSibling || btnDownload.lastChild;
    if (textNode) textNode.textContent = ` ${label}`;
  }

  function resetDownloadBtn() {
    btnDownload.classList.remove('btn-loading');
    const spinner = btnDownload.querySelector('.btn-spinner');
    if (spinner) spinner.remove();
    btnDownload.disabled = selected.size === 0;
    updateDownloadBtn();
  }

  async function downloadAsZip(urls) {
    isDownloading = true;
    btnScan.disabled = true;
    btnSelectAll.disabled = true;
    setDownloadLoading('Preparing…');

    show(progressBar);
    setProgress(0, `Fetching 0 / ${urls.length} GIFs…`);

    const zip = new JSZip();
    const folder = zip.folder('gifs');
    let fetched = 0;
    let failed = 0;
    const usedNames = new Set();

    // Fetch all GIFs in parallel (batched to avoid overwhelming)
    const BATCH_SIZE = 6;

    for (let i = 0; i < urls.length; i += BATCH_SIZE) {
      const batch = urls.slice(i, i + BATCH_SIZE);

      await Promise.all(
        batch.map(async (url) => {
          try {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const blob = await response.blob();

            // Generate unique filename
            let filename;
            try {
              const pathname = new URL(url).pathname;
              filename = pathname.split('/').pop() || `gif_${fetched + 1}.gif`;
            } catch {
              filename = `gif_${fetched + 1}.gif`;
            }
            if (!filename.toLowerCase().endsWith('.gif')) {
              filename += '.gif';
            }
            // Deduplicate
            let uniqueName = filename;
            let counter = 1;
            while (usedNames.has(uniqueName.toLowerCase())) {
              const base = filename.replace(/\.gif$/i, '');
              uniqueName = `${base}_${counter}.gif`;
              counter++;
            }
            usedNames.add(uniqueName.toLowerCase());

            folder.file(uniqueName, blob);
            fetched++;
          } catch {
            failed++;
          }

          const total = fetched + failed;
          const percent = (total / urls.length) * 70; // 70% for fetching
          setProgress(percent, `Fetching ${total} / ${urls.length} GIFs…`);
          setDownloadLoading(`${total}/${urls.length} fetched`);
        })
      );
    }

    if (fetched === 0) {
      hide(progressBar);
      isDownloading = false;
      btnDownload.disabled = selected.size === 0;
      btnScan.disabled = false;
      updateSelectAllBtn();
      showStatus('All downloads failed — try again', 'error');
      return;
    }

    // Generate ZIP
    setProgress(75, 'Creating ZIP file…');
    setDownloadLoading('Zipping…');

    try {
      const zipBlob = await zip.generateAsync(
        { type: 'blob', compression: 'STORE' }, // STORE = no compression, GIFs are already compressed
        (metadata) => {
          const percent = 75 + metadata.percent * 0.25; // 75-100%
          setProgress(percent, 'Creating ZIP file…');
        }
      );

      setProgress(100, 'Saving…');

      // Create a download via blob URL
      const blobUrl = URL.createObjectURL(zipBlob);
      const timestamp = new Date().toISOString().slice(0, 10);

      chrome.downloads.download(
        {
          url: blobUrl,
          filename: `GIF_Grabber_${timestamp}.zip`,
          saveAs: true,
        },
        (downloadId) => {
          // Clean up blob URL after a delay
          setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);

          hide(progressBar);
          isDownloading = false;
          btnScan.disabled = false;
          updateSelectAllBtn();
          resetDownloadBtn();

          if (chrome.runtime.lastError || !downloadId) {
            showStatus('Failed to save ZIP', 'error');
          } else {
            const msg = failed > 0
              ? `ZIP saved! (${fetched} GIFs, ${failed} failed)`
              : `ZIP saved with ${fetched} GIF${fetched > 1 ? 's' : ''}!`;
            showStatus(msg, 'success');
          }
        }
      );
    } catch (err) {
      hide(progressBar);
      isDownloading = false;
      btnScan.disabled = false;
      updateSelectAllBtn();
      resetDownloadBtn();
      showStatus('Failed to create ZIP', 'error');
    }
  }
})();
