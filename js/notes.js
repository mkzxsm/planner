// Розділ «Нотатки»: список ліворуч, редактор праворуч, автозбереження
(() => {
  let el;
  let selectedId = null;
  let query = '';

  const notes = () => Store.get().notes;
  const isPhone = () => matchMedia('(max-width: 720px)').matches;
  const selected = () => notes().find(n => n.id === selectedId);

  function sorted() {
    return notes()
      .filter(n => !query || (n.title + ' ' + n.body).toLowerCase().includes(query))
      .sort((a, b) => (b.pinned - a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
  }

  function renderList() {
    const list = sorted();
    el.querySelector('.nl-items').innerHTML = list.length ? list.map(n => {
      const preview = n.body.trim().split('\n')[0];
      return `
        <li class="${n.id === selectedId ? 'active' : ''}" data-id="${n.id}">
          <div class="nl-title">${n.pinned ? '<span class="pin">📌</span>' : ''}${U.esc(n.title || 'Без назви')}</div>
          <div class="nl-preview">${U.esc(preview || '…')}</div>
          <div class="nl-date">${U.fmtStamp(n.updatedAt)}</div>
        </li>`;
    }).join('') : `<li class="empty">${query ? 'Нічого не знайдено' : 'Нотаток ще немає'}</li>`;
  }

  function renderEditor() {
    const ed = el.querySelector('.note-editor');
    const n = selected();
    el.querySelector('.notes').classList.toggle('editing', !!n);
    if (!n) {
      ed.innerHTML = `<div class="empty">Оберіть нотатку або створіть нову<br><br>
        <button data-act="new">+ Нова нотатка</button></div>`;
      return;
    }
    ed.innerHTML = `
      <input class="ne-title" placeholder="Назва" value="${U.esc(n.title)}">
      <textarea class="ne-body" placeholder="Пишіть тут…">${U.esc(n.body)}</textarea>
      <div class="ne-foot">
        <button class="ghost ne-back" data-act="back">← Нотатки</button>
        <span class="muted ne-stamp">Змінено ${U.fmtStamp(n.updatedAt)}</span>
        <span style="flex:1"></span>
        <button class="ghost" data-act="pin">${n.pinned ? 'Відкріпити' : 'Закріпити'}</button>
        <button class="danger" data-act="del">Видалити</button>
      </div>`;
    const title = ed.querySelector('.ne-title');
    const body = ed.querySelector('.ne-body');
    title.addEventListener('input', () => Store.updateNote(n.id, { title: title.value }));
    body.addEventListener('input', () => Store.updateNote(n.id, { body: body.value }));
  }

  function createNote() {
    const n = Store.addNote();
    selectedId = n.id;
    query = '';
    el.querySelector('.nl-search').value = '';
    renderList();
    renderEditor();
    el.querySelector('.ne-title').focus();
  }

  // Викликається після кожної зміни даних. Редактор не перемальовуємо,
  // щоб не збивати курсор під час набору.
  function refresh() {
    if (selectedId && !selected()) { selectedId = null; renderEditor(); }
    const n = selected();
    const stamp = el.querySelector('.ne-stamp');
    if (n && stamp) stamp.textContent = `Змінено ${U.fmtStamp(n.updatedAt)}`;
    renderList();
  }

  function render(root) {
    el = root;
    if (selectedId && !selected()) selectedId = null;
    if (!selectedId && !isPhone()) selectedId = sorted()[0]?.id ?? null;
    el.innerHTML = `
      <h1>Нотатки</h1>
      <div class="notes">
        <div class="notes-list card">
          <div class="nl-head">
            <input type="search" class="nl-search" placeholder="Пошук…" value="${U.esc(query)}">
            <button data-act="new" title="Нова нотатка">+</button>
          </div>
          <ul class="nl-items"></ul>
        </div>
        <div class="note-editor card"></div>
      </div>`;

    el.querySelector('.notes').addEventListener('click', e => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'new') createNote();
      if (act === 'back') { selectedId = null; renderList(); renderEditor(); }
      if (act === 'pin') { const n = selected(); Store.updateNote(n.id, { pinned: !n.pinned }); renderEditor(); }
      if (act === 'del' && confirm('Видалити нотатку?')) Store.removeNote(selectedId);
      const li = e.target.closest('.nl-items li[data-id]');
      if (li && li.dataset.id !== selectedId) { selectedId = li.dataset.id; renderList(); renderEditor(); }
    });
    el.querySelector('.nl-search').addEventListener('input', e => {
      query = e.target.value.trim().toLowerCase();
      renderList();
    });
    renderList();
    renderEditor();
  }

  Views.notes = { title: 'Нотатки', render, refresh };
})();
