(() => {
  const api = document.querySelector('meta[name="news-api-base"]').content;
  const button = document.querySelector('#refresh-now');
  const message = document.querySelector('#refresh-message');
  let version = null;
  let active = false;
  let timer;
  let posting = false;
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
  const setTime = (id, value) => {
    const el = document.querySelector(id);
    el.textContent = date(value);
    if (value) el.dateTime = value;
  };
  const state = status => {
    active = status.updating;
    setTime('#updated-at', status.updated_at);
    setTime('#next-update-at', status.next_update_at);
    document.querySelector('#refresh-state').textContent = active ? 'ACTUALIZANDO' : status.last_error ? 'CON ERROR' : status.has_data ? 'ACTIVO' : 'SIN DATOS';
    button.disabled = active || posting || status.retry_after > 0;
    button.textContent = active ? 'ACTUALIZANDO…' : status.retry_after > 0 ? `DISPONIBLE EN ${status.retry_after} S` : 'ACTUALIZAR AHORA';
    message.textContent = status.last_error || (active ? 'Buscando noticias. Podés seguir leyendo.' : 'Actualización automática cada 30 minutos.');
  };
  const render = data => {
    const weather = document.querySelector('.header-weather');
    if (data.weather && Number.isFinite(data.weather.temperature) && weather.dataset.local !== 'true') {
      weather.hidden = false;
      weather.querySelector('.header-weather-icon').textContent = data.weather.icon;
      weather.querySelector('strong').textContent = `${Math.round(data.weather.temperature)}°`;
      weather.querySelector('.header-weather-condition').textContent = data.weather.condition.toUpperCase();
      weather.querySelector('.header-weather-location').textContent = data.weather.location.toUpperCase();
    }
    const quotes = document.querySelector('#quotes');
    quotes.replaceChildren();
    const money = value => `$${Number(value || 0).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
    data.quotes.forEach(quote => {
      const article = node('article', 'quote');
      const values = node('div');
      for (const [label, value] of [['COMPRA', quote.buy], ['VENTA', quote.sell]]) {
        const span = node('span', '', `${label} `);
        span.append(node('b', '', money(value)));
        values.append(span);
      }
      article.append(node('p', '', quote.name), values);
      quotes.append(article);
    });
    if (!data.quotes.length) quotes.append(node('p', 'empty', 'Sin cotizaciones disponibles.'));
    const container = document.querySelector('#news-categories');
    const fragment = document.createDocumentFragment();
    if (data.errors.length) {
      const details = node('details', 'system-notice');
      details.append(node('summary', '', `${data.errors.length} fuente(s) sin respuesta`), node('p', '', data.errors.join(' · ')));
      fragment.append(details);
    }
    data.categories.forEach((category, index) => {
      const section = node('section', 'news-section');
      section.id = category.slug;
      const heading = node('div', 'section-heading');
      const label = node('div', 'section-label');
      label.append(node('span', '', String(index + 3).padStart(2, '0')), document.createTextNode(` ${category.eyebrow}`));
      heading.append(label, node('h2', '', category.name));
      const grid = node('div', 'news-grid');
      category.articles.forEach((article, i) => {
        const url = safeURL(article.url);
        if (!url) return;
        const card = node('article', `news-card${i === 0 ? ' featured' : ''}`);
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
        meta.append(node('span', '', article.source), document.createTextNode(` ${date(article.published)}`));
        const link = text => {
          const a = node('a', '', text);
          a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
          return a;
        };
        const title = node('h3'); title.append(link(article.title));
        content.append(meta, title);
        if (article.summary) content.append(node('p', 'summary', article.summary));
        const read = link('LEER FUENTE ↗'); read.className = 'read-more';
        content.append(read); card.append(content); grid.append(card);
      });
      if (!grid.children.length) grid.append(node('div', 'empty-panel', 'Sin noticias disponibles para esta categoría.'));
      section.append(heading, grid); fragment.append(section);
    });
    container.replaceChildren(fragment);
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
    try {
      const status = await request('status');
      state(status);
      if (status.has_data && status.updated_at !== version) {
        const data = await request('dashboard');
        render(data); state(data.status);
      }
    } catch (error) {
      document.querySelector('#refresh-state').textContent = 'SIN CONEXIÓN';
      message.textContent = 'No se pudo conectar al backend. Conservamos la última lectura; reintentando.';
      // Never disable indefinitely after a transient transport failure.
      button.disabled = false;
    } finally { schedule(); }
  };
  button.addEventListener('click', async () => {
    posting = true; button.disabled = true;
    try { const status = await request('refresh', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'}); state(status); }
    catch (error) {
      if (error.data && error.data.result === 'cooldown') state(error.data);
      else message.textContent = 'No se pudo solicitar la actualización. Intentá nuevamente.';
    } finally { posting = false; poll(); }
  });
  poll();
})();
