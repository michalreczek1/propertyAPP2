// ═══════════════════════ INIT ═══════════════════════
async function init() {
  bindLegacyClickActions(document);
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        hydrateInlineStyles(node);
        bindLegacyClickActions(node);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
  document.querySelectorAll('#nav .nav-item').forEach((it) => {
    it.onclick = () => navigate(it.dataset.view);
  });
  const footer = document.querySelector('.rail-footer');
  if (footer) footer.onclick = () => openAccountPanel();
  await loadAuth();
  createMobileNav();
  bindCommandBar();
  window.addEventListener('hashchange', render);
  if (!location.hash) history.replaceState(history.state, '', '#dashboard');
  await render();
  await maybeOpenOnboarding();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
