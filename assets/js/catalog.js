const categories = new Set(['all', 'houses', 'interiors']);
const categoryFromURL = () => {
  const value = new URL(window.location.href).searchParams.get('category');
  return categories.has(value) ? value : 'all';
};

/** Only the category travels in the URL. No user storage is required. */
export function initCatalog() {
  const back = document.querySelector('[data-back-to-projects]');
  if (back) {
    const category = categoryFromURL();
    // Every route back from an object should preserve its selected category,
    // including the desktop navigation and the mobile menu.
    document.querySelectorAll('[data-back-to-projects], a[href="projects.html"]').forEach(link => {
      link.href = `projects.html?category=${category}`;
    });
  }
  const controls = document.querySelector('.filters');
  if (!controls) return;
  controls.hidden = false;
  document.querySelector('#catalog-note').hidden = true;
  const cards = [...document.querySelectorAll('[data-project]')];
  const status = document.querySelector('#filter-status');
  function render(category, announce = true) {
    let visible = 0;
    for (const card of cards) {
      card.hidden = category !== 'all' && card.dataset.category !== category;
      if (!card.hidden) visible += 1;
      card.querySelector('a').href = `${card.dataset.project}.html?category=${category}`;
    }
    controls.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === category)));
    if (status && announce) status.textContent = `Показано объектов: ${visible}.`;
  }
  controls.addEventListener('click', event => {
    const button = event.target.closest('button[data-filter]');
    if (!button || !categories.has(button.dataset.filter)) return;
    const url = new URL(window.location.href);
    url.searchParams.set('category', button.dataset.filter);
    if (url.href !== window.location.href) window.history.pushState(null, '', url);
    render(button.dataset.filter);
  });
  window.addEventListener('popstate', () => render(categoryFromURL()));
  window.addEventListener('pageshow', () => render(categoryFromURL(), false));
  render(categoryFromURL(), false);
}
