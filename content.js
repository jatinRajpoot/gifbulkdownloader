// Content script — deep-scans the page for GIF sources

(() => {
  // Common data attributes used by lazy-loading libraries
  const LAZY_ATTRS = [
    'data-src', 'data-lazy-src', 'data-lazy', 'data-original',
    'data-gif', 'data-animated', 'data-full', 'data-image',
    'data-url', 'data-hi-res-src', 'data-srcset', 'data-lazy-srcset',
    'data-fallback', 'data-load-src', 'data-orig-file',
    'data-large-file', 'data-medium-file', 'data-thumb',
    'data-poster', 'data-bg', 'data-background-image',
  ];

  const GIF_PATTERN = /\.gif(?:\?.*)?$/i;

  /**
   * Check if a URL string points to a .gif file
   */
  function isGif(url) {
    if (!url || typeof url !== 'string') return false;
    url = url.trim();
    if (!url || url === '#' || url.startsWith('data:') || url.startsWith('blob:')) return false;
    try {
      const pathname = new URL(url, location.href).pathname;
      return GIF_PATTERN.test(pathname);
    } catch {
      return false;
    }
  }

  /**
   * Resolve a relative URL to absolute
   */
  function resolve(url) {
    if (!url) return null;
    try {
      return new URL(url.trim(), location.href).href;
    } catch {
      return null;
    }
  }

  /**
   * Extract URLs from a srcset string
   */
  function parseSrcset(srcset) {
    if (!srcset) return [];
    return srcset.split(',').map((entry) => entry.trim().split(/\s+/)[0]).filter(Boolean);
  }

  /**
   * Recursively walk through a root to find all Element nodes,
   * including those inside shadow DOMs.
   */
  function deepQueryAll(root) {
    const elements = [];
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT,
      null,
      false
    );
    // walker.currentNode starts at root (which may be Document or ShadowRoot)
    // — skip it and begin with nextNode() to only collect actual Elements.
    let node = walker.nextNode();
    while (node) {
      elements.push(node);
      // Descend into shadow roots
      if (node.shadowRoot) {
        elements.push(...deepQueryAll(node.shadowRoot));
      }
      node = walker.nextNode();
    }
    return elements;
  }

  /**
   * Collect every unique GIF URL on the page using multiple strategies.
   */
  function collectGifs() {
    const urls = new Set();

    function add(url) {
      const resolved = resolve(url);
      if (resolved) urls.add(resolved);
    }

    try {
      // Get all Element nodes including shadow DOM
      const allElements = deepQueryAll(document);

      // ─── Strategy 1: <img> elements — src, currentSrc, srcset ───
      try {
        allElements
          .filter((el) => el.tagName === 'IMG')
          .forEach((img) => {
            if (isGif(img.src)) add(img.src);
            if (isGif(img.currentSrc)) add(img.currentSrc);
            parseSrcset(img.getAttribute('srcset')).forEach((src) => {
              if (isGif(src)) add(src);
            });
          });
      } catch (e) { console.warn('[GIF Grabber] Strategy 1 error:', e); }

      // ─── Strategy 2: Lazy-loading data attributes on ALL elements ───
      try {
        allElements.forEach((el) => {
          if (typeof el.getAttribute !== 'function') return;
          LAZY_ATTRS.forEach((attr) => {
            const value = el.getAttribute(attr);
            if (!value) return;
            if (isGif(value)) {
              add(value);
            } else {
              parseSrcset(value).forEach((src) => {
                if (isGif(src)) add(src);
              });
            }
          });
        });
      } catch (e) { console.warn('[GIF Grabber] Strategy 2 error:', e); }

      // ─── Strategy 3: Scan ALL data-* attributes for GIF URLs ───
      try {
        allElements.forEach((el) => {
          if (!el.dataset) return;
          Object.values(el.dataset).forEach((value) => {
            if (typeof value === 'string' && isGif(value)) {
              add(value);
            }
          });
        });
      } catch (e) { console.warn('[GIF Grabber] Strategy 3 error:', e); }

      // ─── Strategy 4: <picture> > <source> ───
      try {
        allElements
          .filter((el) => el.tagName === 'SOURCE')
          .forEach((source) => {
            const srcset = source.getAttribute('srcset');
            parseSrcset(srcset).forEach((src) => {
              if (isGif(src)) add(src);
            });
            const src = source.getAttribute('src');
            if (isGif(src)) add(src);
          });
      } catch (e) { console.warn('[GIF Grabber] Strategy 4 error:', e); }

      // ─── Strategy 5: <video>/<source> with .gif ───
      try {
        allElements
          .filter((el) => el.tagName === 'VIDEO' || (el.tagName === 'SOURCE' && el.closest('video')))
          .forEach((el) => {
            const src = el.src || el.getAttribute('src');
            if (isGif(src)) add(src);
          });
      } catch (e) { console.warn('[GIF Grabber] Strategy 5 error:', e); }

      // ─── Strategy 6: CSS background-image ───
      try {
        allElements.forEach((el) => {
          try {
            const bg = getComputedStyle(el).backgroundImage;
            if (bg && bg !== 'none') {
              const matches = bg.matchAll(/url\(["']?(.*?)["']?\)/g);
              for (const match of matches) {
                if (isGif(match[1])) add(match[1]);
              }
            }
          } catch {}
        });
      } catch (e) { console.warn('[GIF Grabber] Strategy 6 error:', e); }

      // ─── Strategy 7: Inline style attributes ───
      try {
        allElements.forEach((el) => {
          if (typeof el.getAttribute !== 'function') return;
          const style = el.getAttribute('style');
          if (style) {
            const matches = style.matchAll(/url\(["']?(.*?)["']?\)/g);
            for (const match of matches) {
              if (isGif(match[1])) add(match[1]);
            }
          }
        });
      } catch (e) { console.warn('[GIF Grabber] Strategy 7 error:', e); }

      // ─── Strategy 8: <a> links pointing to .gif files ───
      try {
        allElements
          .filter((el) => el.tagName === 'A')
          .forEach((a) => {
            const href = a.href || a.getAttribute('href');
            if (isGif(href)) add(href);
          });
      } catch (e) { console.warn('[GIF Grabber] Strategy 8 error:', e); }

      // ─── Strategy 9: Performance API — catch GIFs loaded via network ───
      try {
        const resources = performance.getEntriesByType('resource');
        resources.forEach((entry) => {
          if (isGif(entry.name)) add(entry.name);
        });
      } catch (e) { console.warn('[GIF Grabber] Strategy 9 error:', e); }

      // ─── Strategy 10: Scan same-origin iframes ───
      try {
        allElements
          .filter((el) => el.tagName === 'IFRAME')
          .forEach((iframe) => {
            try {
              const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
              if (iframeDoc) {
                const iframeElements = deepQueryAll(iframeDoc);
                iframeElements.forEach((el) => {
                  if (el.tagName === 'IMG') {
                    if (isGif(el.src)) add(el.src);
                    if (isGif(el.currentSrc)) add(el.currentSrc);
                  }
                  if (el.dataset) {
                    Object.values(el.dataset).forEach((value) => {
                      if (typeof value === 'string' && isGif(value)) add(value);
                    });
                  }
                  LAZY_ATTRS.forEach((attr) => {
                    const value = el.getAttribute?.(attr);
                    if (value && isGif(value)) add(value);
                  });
                });
                try {
                  const iframePerf = iframe.contentWindow?.performance;
                  if (iframePerf) {
                    iframePerf.getEntriesByType('resource').forEach((entry) => {
                      if (isGif(entry.name)) add(entry.name);
                    });
                  }
                } catch {}
              }
            } catch {}
          });
      } catch (e) { console.warn('[GIF Grabber] Strategy 10 error:', e); }

      // ─── Strategy 11: Scan raw page HTML for GIF URLs ───
      try {
        const html = document.documentElement.outerHTML;
        const urlPattern = /https?:\/\/[^\s"'<>\\]+\.gif(?:\?[^\s"'<>\\]*)?/gi;
        const htmlMatches = html.match(urlPattern);
        if (htmlMatches) {
          htmlMatches.forEach((url) => {
            const clean = url.replace(/[),;}\]]+$/, '');
            if (isGif(clean)) add(clean);
          });
        }
      } catch (e) { console.warn('[GIF Grabber] Strategy 11 error:', e); }

    } catch (e) {
      console.error('[GIF Grabber] Fatal scan error:', e);
    }

    urls.delete(null);
    return [...urls];
  }

  // Listen for requests from popup
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.action === 'scanGifs') {
      const gifs = collectGifs();
      sendResponse({ gifs });
    }
    return true; // keep the channel open for async
  });
})();
