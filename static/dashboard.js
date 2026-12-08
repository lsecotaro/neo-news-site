(() => {
  const api = document.querySelector('meta[name="news-api-base"]').content;
  const button = document.querySelector('#refresh-now');
  const label = document.querySelector('#refresh-label');
  const message = document.querySelector('#refresh-message');
  const container = document.querySelector('#news-categories');
  const tabs = [...document.querySelectorAll('[role="tab"][data-category]')];
  let dashboard = null;
  let selected = 'portada';
  let version = null;
  let active = false;
  let timer;
  let posting = false;
  let polling = false;
  let actionError = '';

  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const safeURL = value => {
    try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; }
    catch { return ''; }
  };
  const date = value => {
    const d = new Date(value);
    return value && !Number.isNaN(d.getTime()) ? new Intl.DateTimeFormat('es-AR', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    }).format(d) : '—';
  };
  const relative = (value, future = false) => {
    if (!value || Number.isNaN(new Date(value).getTime())) return '—';
    const minutes = Math.round((new Date(value).getTime() - Date.now()) / 60000);
    if (future) return minutes > 0 ? `en ${minutes} min` : 'en breve';
    return minutes >= -1 ? 'recién' : `hace ${Math.abs(minutes)} min`;
  };
  const setTime = (id, value, future) => {
    const el = document.querySelector(id);
    el.textContent = relative(value, future);
    el.title = date(value);
    if (value) el.dateTime = value;
    else el.removeAttribute('datetime');
  };
  const state = status => {
    active = status.updating;
    const partial = Boolean(dashboard?.errors?.length);
    setTime('#updated-at', status.updated_at, false);
    setTime('#next-update-at', status.next_update_at, true);
    document.querySelector('#refresh-state').textContent = active ? 'ACTUALIZANDO' : status.last_error ? 'CON ERROR' : !status.has_data ? 'SIN DATOS' : partial ? 'DATOS PARCIALES' : 'AL DÍA';
    document.querySelector('.status-panel').dataset.state = status.last_error ? 'error' : partial ? 'partial' : 'ok';
    button.disabled = active || posting || status.retry_after > 0;
    label.textContent = active ? 'ACTUALIZANDO…' : status.retry_after > 0 ? `ESPERÁ ${status.retry_after} S` : 'ACTUALIZAR';
    message.textContent = actionError || status.last_error || (active ? 'Buscando noticias. Podés seguir leyendo.' : partial ? 'Algunas fuentes no respondieron. Conservamos sus últimas noticias disponibles.' : !status.has_data ? 'Preparando el primer tablero. Reintentaremos automáticamente.' : '');
    if (!status.has_data) {
      const placeholder = document.querySelector('#news-placeholder');
      if (placeholder) placeholder.textContent = status.last_error || 'La primera actualización todavía no terminó. Podés solicitar otra desde Actualizar.';
      container.setAttribute('aria-busy', String(active));
    }
  };

  const selectCategory = (slug, focus = false) => {
    selected = tabs.some(tab => tab.dataset.category === slug) ? slug : 'portada';
    tabs.forEach(tab => {
      const isSelected = tab.dataset.category === selected;
      tab.setAttribute('aria-selected', String(isSelected));
      tab.tabIndex = isSelected ? 0 : -1;
      if (isSelected && focus) tab.focus({preventScroll: true});
    });
    container.setAttribute('aria-labelledby', `tab-${selected}`);
    if (dashboard) renderNews();
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectCategory(tab.dataset.category));
    tab.addEventListener('keydown', event => {
      let next;
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      if (next !== undefined) {
        event.preventDefault();
        selectCategory(tabs[next].dataset.category, true);
      }
    });
  });

  const renderArticle = (article, featured) => {
    const url = safeURL(article.url);
    if (!url) return null;
    const card = node('article', `news-card${featured ? ' featured' : ''}`);
    const imageURL = safeURL(article.image);
    if (imageURL) {
      const wrap = node('div', 'image-wrap');
      const img = node('img');
      img.src = imageURL; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => wrap.remove(), {once: true});
      wrap.append(img); card.append(wrap);
    }
    const content = node('div', 'card-content');
    const meta = node('p', 'meta');
    const time = node('time', '', date(article.published));
    if (article.published) time.dateTime = article.published;
    meta.append(node('span', '', article.source), time);
    const link = text => {
      const a = node('a', '', text);
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      return a;
    };
    const title = node('h4'); title.append(link(article.title));
    content.append(meta, title);
    if (article.summary) content.append(node('p', 'summary', article.summary));
    const read = link('LEER EN LA FUENTE ↗'); read.className = 'read-more';
    content.append(read); card.append(content);
    return card;
  };

  function renderNews() {
    const categories = dashboard.categories.filter(c => selected === 'portada' || c.slug === selected);
    const total = categories.reduce((sum, c) => sum + c.articles.length, 0);
    const visible = categories.reduce((sum, c) => sum + (selected === 'portada' ? Math.min(3, c.articles.length) : c.articles.length), 0);
    const fragment = document.createDocumentFragment();
    const heading = node('div', 'reading-heading');
    heading.append(node('h2', '', selected === 'portada' ? 'En portada' : categories[0]?.name || 'Noticias'),
      node('p', '', selected === 'portada' ? `${visible} de ${total} notas` : `${total} notas`));
    fragment.append(heading);
    let firstArticle = true;
    categories.forEach(category => {
      const section = node('section', 'news-section');
      section.dataset.category = category.slug;
      const sectionHeading = node('div', 'section-heading');
      const title = node('h3', '', category.name);
      title.id = `heading-${category.slug}`;
      section.setAttribute('aria-labelledby', title.id);
      sectionHeading.append(title);
      if (selected === 'portada') {
        const more = node('button', 'category-link', `Ver todas (${category.articles.length}) ↗`);
        more.type = 'button';
        more.addEventListener('click', () => selectCategory(category.slug, true));
        sectionHeading.append(more);
      }
      section.append(sectionHeading);
      const grid = node('div', 'news-grid');
      const articles = selected === 'portada' ? category.articles.slice(0, 3) : category.articles;
      articles.forEach(article => {
        const card = renderArticle(article, firstArticle);
        if (card) { grid.append(card); firstArticle = false; }
      });
      if (!grid.children.length) grid.append(node('div', 'empty-panel', 'Sin noticias disponibles para esta categoría.'));
      section.append(grid); fragment.append(section);
    });
    if (!categories.length) fragment.append(node('p', 'empty-panel', 'Esta sección no tiene noticias disponibles.'));
    container.replaceChildren(fragment);
    container.setAttribute('aria-busy', 'false');
  }

  const render = data => {
    dashboard = data;
    const weather = document.querySelector('.header-weather');
    if (data.weather && Number.isFinite(data.weather.temperature) && weather.dataset.local !== 'true') {
      weather.hidden = false;
      weather.querySelector('.header-weather-icon').textContent = data.weather.icon;
      weather.querySelector('strong').textContent = `${Math.round(data.weather.temperature)}°`;
      weather.querySelector('.header-weather-condition').textContent = data.weather.condition.toUpperCase();
      weather.querySelector('.header-weather-location').textContent = data.weather.location.toUpperCase();
    }
    const quotes = document.querySelector('#quotes');
    const fragment = document.createDocumentFragment();
    const money = value => typeof value === 'number' && Number.isFinite(value) ? `$${value.toLocaleString('es-AR', {maximumFractionDigits: 2})}` : '—';
    data.quotes.forEach(quote => {
      const article = node('article', 'quote');
      article.append(node('p', '', `${quote.name} / venta`), node('strong', 'quote-sell', money(quote.sell)), node('span', 'quote-buy', `Compra ${money(quote.buy)}`));
      fragment.append(article);
    });
    if (!data.quotes.length) fragment.append(node('p', 'empty', 'Sin cotizaciones disponibles.'));
    quotes.replaceChildren(fragment);
    quotes.setAttribute('aria-busy', 'false');
    const errors = data.errors || [];
    const details = document.querySelector('#system-details');
    details.classList.toggle('has-errors', errors.length > 0);
    document.querySelector('#sources-summary').textContent = errors.length ? `${errors.length} fuente(s) sin respuesta · Ver detalles` : 'Detalles de actualización y fuentes';
    document.querySelector('#source-errors').replaceChildren(...errors.map(error => node('li', '', error)));
    tabs.forEach(tab => {
      const count = tab.dataset.category === 'portada' ? data.categories.reduce((sum, c) => sum + c.articles.length, 0) : data.categories.find(c => c.slug === tab.dataset.category)?.articles.length || 0;
      tab.querySelector('.tab-count').textContent = count;
    });
    renderNews();
    version = data.updated_at;
  };
  const request = async (path, options) => {
    const response = await fetch(`${api}/${path}`, {cache: 'no-store', ...options, signal: AbortSignal.timeout(12000)});
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error || `HTTP ${response.status}`), {data});
    return data;
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(poll, active || button.disabled ? 3000 : 30000);
  };
  const poll = async () => {
    if (polling) return;
    polling = true;
    try {
      const status = await request('status');
      // Fetch only changed snapshots. Switching categories never makes a request.
      if (status.has_data && status.updated_at !== version) render(await request('dashboard'));
      state(status);
    } catch (error) {
      document.querySelector('#refresh-state').textContent = 'SIN CONEXIÓN';
      document.querySelector('.status-panel').dataset.state = 'error';
      message.textContent = dashboard ? 'No se pudo conectar al backend. Conservamos la última lectura y reintentaremos.' : 'No se pudo conectar al backend. Reintentaremos automáticamente; también podés usar Actualizar.';
      if (!dashboard) {
        container.setAttribute('aria-busy', 'false');
        document.querySelector('#news-placeholder').textContent = 'No pudimos cargar el tablero. Comprobá tu conexión y reintentá.';
      }
      button.disabled = posting;
      label.textContent = 'REINTENTAR';
    } finally { polling = false; schedule(); }
  };
  button.addEventListener('click', async () => {
    clearTimeout(timer);
    posting = true; button.disabled = true; actionError = '';
    try { state(await request('refresh', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'})); }
    catch (error) {
      if (error.data?.result === 'cooldown') state(error.data);
      else actionError = 'No se pudo solicitar la actualización. Intentá nuevamente.';
    } finally { posting = false; await poll(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { clearTimeout(timer); poll(); }
  });
  poll();
})();
