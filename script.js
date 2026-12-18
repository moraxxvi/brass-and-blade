/*
  Brass & Blade — онлайн-запись (демо).
  Все данные вымышленные: услуги, мастера, расписание, номер WhatsApp.
  Итог записи — ссылка wa.me с готовым текстом, сервера нет.
*/
(function () {
  'use strict';

  // ===== Настройки =====
  const WHATSAPP_NUMBER = '77001234567';   // вымышленный номер из «Контактов»
  const TIME_ZONE = 'Asia/Almaty';         // всё время на сайте — по Алматы
  const OPEN_MIN = 10 * 60;                // открытие 10:00 (в минутах от полуночи)
  const CLOSE_MIN = 21 * 60;               // закрытие 21:00
  const STEP_MIN = 30;                     // шаг сетки слотов
  const DAYS_AHEAD = 7;                    // сколько дней показывать в ленте
  const BUSY_PERCENT = 30;                 // примерно столько получасовок «занято»

  // Услуги — те же, что в прайсе (цены совпадают с разделом «Услуги и цены»)
  const SERVICES = [
    { id: 'haircut',  name: 'Мужская стрижка',            price: 7000,  duration: 60 },
    { id: 'clipper',  name: 'Стрижка машинкой',           price: 5000,  duration: 30 },
    { id: 'beard',    name: 'Моделирование бороды',       price: 4500,  duration: 30 },
    { id: 'combo',    name: 'Стрижка + борода',           price: 10500, duration: 90 },
    { id: 'shave',    name: 'Бритьё опасной бритвой',     price: 5000,  duration: 45 },
    { id: 'kids',     name: 'Детская стрижка (до 12 лет)', price: 5000, duration: 40 }
  ];

  // Мастера (id совпадают с data-master на кнопках в разделе «Мастера»)
  // rating и reviews — демо-цифры, те же, что на карточках в разделе «Мастера»
  const MASTERS = [
    { id: 'arman',   name: 'Арман',  dative: 'Арману',  photo: 'img/arman.jpg',   note: 'Короткие и детские', rating: '4,9', reviews: 41 },
    { id: 'daniyar', name: 'Данияр', dative: 'Данияру', photo: 'img/daniyar.jpg', note: 'Классика и фейды',   rating: '4,9', reviews: 48 },
    { id: 'timur',   name: 'Тимур',  dative: 'Тимуру',  photo: 'img/timur.jpg',   note: 'Борода и бритьё',    rating: '4,8', reviews: 38 }
  ];
  const ANY_MASTER = { id: 'any', name: 'Любой свободный', note: 'Подберём, кто свободен' };

  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const WEEKDAYS_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

  // ===== Состояние записи =====
  const state = {
    serviceId: null,
    masterId: null,
    dayOffset: 0,   // 0 — сегодня, 1 — завтра и т.д.
    slot: null      // начало в минутах от полуночи, например 840 = 14:00
  };

  // ===== Элементы страницы =====
  const $ = (id) => document.getElementById(id);
  const el = {
    serviceList: $('service-list'),
    masterList: $('master-list'),
    dayList: $('day-list'),
    slotList: $('slot-list'),
    slotMessage: $('slot-message'),
    name: $('client-name'),
    comment: $('client-comment'),
    waLink: $('wa-link'),
    hint: $('summary-hint'),
    sum: {
      service: $('sum-service'),
      master: $('sum-master'),
      time: $('sum-time'),
      duration: $('sum-duration'),
      price: $('sum-price')
    }
  };
  if (!el.serviceList) return; // раздела записи нет — ничего не делаем

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ===== Помощники: время, деньги, текст =====

  // Текущие дата и время в Алматы, независимо от часового пояса телефона
  function almatyNow() {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', hourCycle: 'h23'
      }).formatToParts(new Date());
      const get = (type) => Number(parts.find((p) => p.type === type).value);
      return { y: get('year'), m: get('month'), d: get('day'), minutes: get('hour') * 60 + get('minute') };
    } catch (e) {
      // Запасной вариант: Алматы = UTC+5
      const t = new Date(Date.now() + 5 * 3600 * 1000);
      return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(),
        minutes: t.getUTCHours() * 60 + t.getUTCMinutes() };
    }
  }

  // День через offset дней от сегодняшнего (по Алматы)
  function dayInfo(offset) {
    const now = almatyNow();
    const date = new Date(Date.UTC(now.y, now.m - 1, now.d + offset));
    const pad = (n) => String(n).padStart(2, '0');
    return {
      offset: offset,
      iso: date.getUTCFullYear() + '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate()),
      day: date.getUTCDate(),
      month: date.getUTCMonth(),
      weekday: date.getUTCDay()
    };
  }

  function dayLabel(info) {
    if (info.offset === 0) return 'Сегодня';
    if (info.offset === 1) return 'Завтра';
    const w = WEEKDAYS_SHORT[info.weekday];
    return w.charAt(0).toUpperCase() + w.slice(1);
  }

  // 840 → «14:00»
  function timeText(minutes) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }

  // 10500 → «10 500 ₸»
  function priceText(sum) {
    return String(sum).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₸';
  }

  // 90 → «1 ч 30 мин», 45 → «45 мин»
  function durationText(min) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (!h) return m + ' мин';
    return m ? h + ' ч ' + m + ' мин' : h + ' ч';
  }

  const findService = () => SERVICES.find((s) => s.id === state.serviceId) || null;
  const findMaster = () => (state.masterId === 'any' ? ANY_MASTER : MASTERS.find((m) => m.id === state.masterId) || null);

  // ===== «Занятость» мастеров =====
  // Детерминированная псевдослучайность: одна и та же дата + мастер + получасовка
  // всегда дают один и тот же результат, поэтому после перезагрузки сетка та же.
  function hash(str) {
    let h = 2166136261; // FNV-1a
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function isCellBusy(iso, masterId, cellStart) {
    return hash(iso + '|' + masterId + '|' + cellStart) % 100 < BUSY_PERCENT;
  }

  // Свободен ли конкретный мастер весь отрезок [start, start + duration)
  function masterFree(iso, masterId, start, duration) {
    for (let t = start - (start % STEP_MIN); t < start + duration; t += STEP_MIN) {
      if (isCellBusy(iso, masterId, t)) return false;
    }
    return true;
  }

  // Статус слота: 'free' | 'busy' | 'past'
  function slotStatus(info, start, duration) {
    if (info.offset === 0 && start <= almatyNow().minutes) return 'past';
    const ids = state.masterId && state.masterId !== 'any'
      ? [state.masterId]
      : MASTERS.map((m) => m.id); // «Любой» или мастер ещё не выбран — хватит любого свободного
    return ids.some((id) => masterFree(info.iso, id, start, duration)) ? 'free' : 'busy';
  }

  // Начала слотов, при которых услуга успевает закончиться до закрытия
  function slotStarts(duration) {
    const list = [];
    for (let t = OPEN_MIN; t + duration <= CLOSE_MIN; t += STEP_MIN) list.push(t);
    return list;
  }

  function currentDuration() {
    const s = findService();
    return s ? s.duration : STEP_MIN;
  }

  // ===== Отрисовка =====
  function renderServices() {
    el.serviceList.innerHTML = '';
    SERVICES.forEach((s) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'choice service-card';
      b.dataset.service = s.id;
      b.setAttribute('aria-pressed', String(state.serviceId === s.id));
      b.innerHTML =
        '<span class="choice-name"></span>' +
        '<span class="choice-meta"><span class="choice-duration"></span> · <span class="choice-price"></span></span>';
      b.querySelector('.choice-name').textContent = s.name;
      b.querySelector('.choice-duration').textContent = durationText(s.duration);
      b.querySelector('.choice-price').textContent = priceText(s.price);
      el.serviceList.appendChild(b);
    });
  }

  function renderMasters() {
    el.masterList.innerHTML = '';
    MASTERS.concat(ANY_MASTER).forEach((m) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'choice master-card';
      b.dataset.master = m.id;
      b.setAttribute('aria-pressed', String(state.masterId === m.id));
      if (m.photo) {
        const img = document.createElement('img');
        img.className = 'master-photo';
        img.src = m.photo;
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        b.appendChild(img);
      } else {
        const ph = document.createElement('span');
        ph.className = 'master-photo master-photo-any';
        ph.setAttribute('aria-hidden', 'true');
        ph.textContent = '&';
        b.appendChild(ph);
      }
      const name = document.createElement('span');
      name.className = 'choice-name';
      name.textContent = m.name;
      const note = document.createElement('span');
      note.className = 'choice-meta';
      note.textContent = m.note;
      b.append(name);
      // Маленький рейтинг под именем (у «Любого свободного» его нет)
      if (m.rating) {
        const r = document.createElement('span');
        r.className = 'master-rating';
        r.textContent = '★ ' + m.rating;
        r.setAttribute('aria-label', 'рейтинг ' + m.rating + ' из 5');
        b.append(r);
      }
      b.append(note);
      el.masterList.appendChild(b);
    });
  }

  function renderDays() {
    el.dayList.innerHTML = '';
    for (let i = 0; i < DAYS_AHEAD; i++) {
      const info = dayInfo(i);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'day';
      b.dataset.offset = String(i);
      b.dataset.date = info.iso;
      b.setAttribute('aria-pressed', String(state.dayOffset === i));
      b.innerHTML = '<span class="day-label"></span><span class="day-date"></span>';
      b.querySelector('.day-label').textContent = dayLabel(info);
      b.querySelector('.day-date').textContent = info.day + ' ' + MONTHS[info.month].slice(0, 3);
      b.setAttribute('aria-label', dayLabel(info) + ', ' + info.day + ' ' + MONTHS[info.month]);
      el.dayList.appendChild(b);
    }
  }

  function renderSlots() {
    const info = dayInfo(state.dayOffset);
    const duration = currentDuration();
    el.slotList.innerHTML = '';
    let freeCount = 0;

    slotStarts(duration).forEach((start) => {
      const status = slotStatus(info, start, duration);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'slot';
      b.dataset.time = timeText(start);
      b.dataset.status = status;
      b.textContent = timeText(start);
      if (status === 'free') {
        freeCount++;
        b.setAttribute('aria-pressed', String(state.slot === start));
      } else {
        b.disabled = true;
        b.title = status === 'past' ? 'Время прошло' : 'Занято';
        b.setAttribute('aria-label', timeText(start) + ', ' + b.title.toLowerCase());
      }
      el.slotList.appendChild(b);
    });

    // Подсказка под сеткой
    let msg = '';
    if (!freeCount) {
      msg = state.dayOffset === 0
        ? 'На сегодня свободного времени уже нет — выберите другой день.'
        : 'В этот день всё занято — выберите другой день или мастера.';
    } else if (!state.serviceId) {
      msg = 'Сначала выберите услугу — от неё зависит, сколько времени займёт визит.';
    } else {
      msg = 'Свободно: ' + freeCount + '. Зачёркнутое — занято или уже прошло.';
    }
    el.slotMessage.textContent = msg;
  }

  // Если выбранное время больше не подходит (сменили услугу/мастера/время прошло) — сбрасываем
  function validateSlot() {
    if (state.slot === null) return '';
    const info = dayInfo(state.dayOffset);
    const duration = currentDuration();
    const fits = slotStarts(duration).includes(state.slot) && slotStatus(info, state.slot, duration) === 'free';
    if (!fits) {
      state.slot = null;
      return 'Выбранное время не подходит — выберите другое.';
    }
    return '';
  }

  // Обновляем значение в итоговой карточке (с короткой анимацией, если оно поменялось)
  function setSum(node, text) {
    if (node.textContent === text) return;
    node.textContent = text;
    node.classList.remove('is-updated');
    void node.offsetWidth; // перезапуск анимации
    node.classList.add('is-updated');
  }

  function renderSummary() {
    const s = findService();
    const m = findMaster();
    const info = dayInfo(state.dayOffset);

    setSum(el.sum.service, s ? s.name : '—');
    setSum(el.sum.master, m ? m.name : '—');
    setSum(el.sum.time, state.slot !== null
      ? WEEKDAYS_SHORT[info.weekday] + ', ' + info.day + ' ' + MONTHS[info.month] + '\n' +
        timeText(state.slot) + (s ? '–' + timeText(state.slot + s.duration) : '')
      : '—');
    setSum(el.sum.duration, s ? durationText(s.duration) : '—');
    setSum(el.sum.price, s ? priceText(s.price) : '—');

    // Чего не хватает для записи
    const missing = [];
    if (!s) missing.push('услугу');
    if (!m) missing.push('мастера');
    if (state.slot === null) missing.push('время');

    const ready = missing.length === 0;
    el.waLink.classList.toggle('is-disabled', !ready);
    el.waLink.setAttribute('aria-disabled', String(!ready));
    if (ready) {
      el.waLink.href = buildWhatsAppUrl(s, m, info);
      el.waLink.removeAttribute('role');
      el.hint.textContent = el.name.value.trim()
        ? 'Откроется WhatsApp с готовым сообщением — останется нажать «Отправить».'
        : 'Совет: укажите имя, чтобы мастер знал, как к вам обращаться.';
    } else {
      el.waLink.removeAttribute('href');
      el.waLink.setAttribute('role', 'link');
      el.hint.textContent = 'Чтобы записаться, выберите ' + joinRu(missing) + '.';
    }

    renderStepper(!!s, !!m, state.slot !== null);
  }

  // ['услугу','мастера','время'] → «услугу, мастера и время»
  function joinRu(list) {
    if (list.length < 2) return list.join('');
    return list.slice(0, -1).join(', ') + ' и ' + list[list.length - 1];
  }

  function renderStepper(hasService, hasMaster, hasTime) {
    const done = { service: hasService, master: hasMaster, time: hasTime, done: hasService && hasMaster && hasTime };
    document.querySelectorAll('.stepper a').forEach((a) => {
      a.classList.toggle('is-done', !!done[a.dataset.step]);
    });
  }

  // Текст сообщения в WhatsApp
  function buildWhatsAppUrl(s, m, info) {
    const lines = [
      'Здравствуйте! Хочу записаться в Brass & Blade (запись с сайта).',
      '',
      'Услуга: ' + s.name,
      'Мастер: ' + (m.id === 'any' ? 'любой свободный' : m.name),
      'Дата: ' + info.day + ' ' + MONTHS[info.month] + ', ' + WEEKDAYS_FULL[info.weekday],
      'Время: ' + timeText(state.slot) + '–' + timeText(state.slot + s.duration) + ' (' + durationText(s.duration) + ')',
      'Стоимость: ' + priceText(s.price)
    ];
    const name = el.name.value.trim();
    const comment = el.comment.value.trim();
    if (name) lines.push('Имя: ' + name);
    if (comment) lines.push('Комментарий: ' + comment);
    lines.push('', 'Подтвердите, пожалуйста, запись.');
    return 'https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent(lines.join('\n'));
  }

  // Подсветка выбранной карточки внутри группы
  function markPressed(container, attr, value) {
    container.querySelectorAll('[aria-pressed]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset[attr] === String(value)));
    });
  }

  // Плавно прокрутить к шагу (на телефоне шаги идут один под другим)
  function scrollToStep(id) {
    const target = $(id);
    if (!target) return;
    target.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
  }

  // ===== Выбор пользователем =====
  function selectService(id, scroll) {
    state.serviceId = id;
    markPressed(el.serviceList, 'service', id);
    const warn = validateSlot();
    renderSlots();
    if (warn) el.slotMessage.textContent = warn;
    renderSummary();
    if (scroll) scrollToStep(state.masterId ? 'step-time' : 'step-master');
  }

  function selectMaster(id, scroll) {
    state.masterId = id;
    markPressed(el.masterList, 'master', id);
    const warn = validateSlot();
    renderSlots();
    if (warn) el.slotMessage.textContent = warn;
    renderSummary();
    if (scroll) scrollToStep('step-time');
  }

  function selectDay(offset) {
    if (state.dayOffset !== offset) state.slot = null; // время относится к дню
    state.dayOffset = offset;
    markPressed(el.dayList, 'offset', offset);
    renderSlots();
    renderSummary();
  }

  function selectSlot(start) {
    state.slot = start;
    markPressed(el.slotList, 'time', timeText(start));
    renderSummary();
    scrollToStep('step-contacts');
  }

  el.serviceList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-service]');
    if (b) selectService(b.dataset.service, true);
  });

  el.masterList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-master]');
    if (b) selectMaster(b.dataset.master, true);
  });

  el.dayList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-offset]');
    if (b) selectDay(Number(b.dataset.offset));
  });

  el.slotList.addEventListener('click', (e) => {
    const b = e.target.closest('.slot');
    if (!b || b.disabled) return;
    const [h, m] = b.dataset.time.split(':').map(Number);
    selectSlot(h * 60 + m);
  });

  // Имя и комментарий сразу попадают в текст сообщения
  el.name.addEventListener('input', renderSummary);
  el.comment.addEventListener('input', renderSummary);

  // Неактивная кнопка никуда не ведёт, а подсказывает, чего не хватает
  el.waLink.addEventListener('click', (e) => {
    if (el.waLink.classList.contains('is-disabled')) {
      e.preventDefault();
      if (!state.serviceId) scrollToStep('step-service');
      else if (!state.masterId) scrollToStep('step-master');
      else scrollToStep('step-time');
    }
  });

  // Предвыбор мастера снаружи записи: кнопки «Записаться к …» в «Мастерах» и в лайтбоксе «Работ»
  function bookWithMaster(masterId) {
    if (!MASTERS.some((m) => m.id === masterId)) return;
    selectMaster(masterId, false);
    // Если услуга ещё не выбрана — начинаем с неё, иначе сразу к времени
    scrollToStep(state.serviceId ? 'step-time' : 'booking');
    const step = $('step-master');
    step.classList.remove('is-flash');
    void step.offsetWidth;
    step.classList.add('is-flash');
    history.replaceState(null, '', '#booking');
  }

  document.querySelectorAll('.barber-book[data-master]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      bookWithMaster(a.dataset.master);
    });
  });

  // Лайтбокс «Работ» просит записать к мастеру через это событие
  document.addEventListener('bb:book-master', (e) => bookWithMaster(e.detail.master));

  // Раз в минуту обновляем слоты: сегодняшние прошедшие становятся недоступны
  setInterval(() => {
    const warn = validateSlot();
    renderDays();
    renderSlots();
    if (warn) el.slotMessage.textContent = warn;
    renderSummary();
  }, 60 * 1000);

  // ===== Старт =====
  renderServices();
  renderMasters();
  renderDays();
  // Если сегодня свободного времени уже нет — сразу показываем завтра
  const todayHasFree = slotStarts(STEP_MIN).some((t) => slotStatus(dayInfo(0), t, STEP_MIN) === 'free');
  state.dayOffset = todayHasFree ? 0 : 1;
  markPressed(el.dayList, 'offset', state.dayOffset);
  renderSlots();
  renderSummary();
})();


/*
  Раздел «Работы» (фильтр + лайтбокс) и фильтр отзывов.
  С записью связан только событием 'bb:book-master' — запись слушает его и предвыбирает мастера.
*/
(function () {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const DATIVE = { arman: 'Арману', daniyar: 'Данияру', timur: 'Тимуру' };
  const NAMES = { arman: 'Арман', daniyar: 'Данияр', timur: 'Тимур' };

  // ===== Фильтр-чипсы: показывает карточки только выбранного мастера =====
  // chipsId — группа чипсов, items — карточки с data-master
  function setupFilter(chipsId, itemSelector) {
    const chips = document.getElementById(chipsId);
    if (!chips) return null;
    const items = () => document.querySelectorAll(itemSelector);

    function apply(master) {
      chips.querySelectorAll('.chip').forEach((c) => {
        c.setAttribute('aria-pressed', String(c.dataset.filter === master));
      });
      items().forEach((item) => {
        const show = master === 'all' || item.dataset.master === master;
        item.hidden = !show;
        // Короткое появление (только opacity/transform)
        item.classList.remove('is-in');
        if (show && !reduceMotion.matches) {
          void item.offsetWidth;
          item.classList.add('is-in');
        }
      });
    }

    chips.addEventListener('click', (e) => {
      const c = e.target.closest('.chip');
      if (c) apply(c.dataset.filter);
    });
    return apply;
  }

  const filterWorks = setupFilter('works-filter', '#works-grid .work');
  const filterReviews = setupFilter('reviews-filter', '#reviews-list .review');

  function scrollToId(id) {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
    history.replaceState(null, '', '#' + id);
  }

  // «Смотреть работы» и «48 отзывов» на карточках мастеров: включаем фильтр и листаем к разделу
  document.querySelectorAll('[data-works-master]').forEach((a) => {
    a.addEventListener('click', (e) => {
      if (!filterWorks) return;
      e.preventDefault();
      filterWorks(a.dataset.worksMaster);
      scrollToId('works');
    });
  });
  document.querySelectorAll('[data-reviews-master]').forEach((a) => {
    a.addEventListener('click', (e) => {
      if (!filterReviews) return;
      e.preventDefault();
      filterReviews(a.dataset.reviewsMaster);
      scrollToId('reviews');
    });
  });

  // ===== Лайтбокс =====
  const box = document.getElementById('lightbox');
  const grid = document.getElementById('works-grid');
  if (!box || !grid || typeof box.showModal !== 'function') return; // старый браузер — фото просто без увеличения

  const lb = {
    img: document.getElementById('lightbox-img'),
    style: document.getElementById('lightbox-style'),
    master: document.getElementById('lightbox-master'),
    book: document.getElementById('lightbox-book'),
    prev: document.getElementById('lightbox-prev'),
    next: document.getElementById('lightbox-next'),
    count: document.getElementById('lightbox-count'),
    close: document.getElementById('lightbox-close')
  };
  let list = [];   // кнопки фото, видимые при текущем фильтре
  let index = 0;   // какое из них открыто

  function show(i) {
    index = i;
    const btn = list[index];
    const pic = btn.querySelector('img');
    const master = btn.closest('.work').dataset.master;
    lb.img.src = pic.getAttribute('src');
    lb.img.alt = pic.alt;
    lb.style.textContent = btn.dataset.style;
    lb.master.textContent = 'Мастер: ' + NAMES[master];
    lb.book.textContent = 'Записаться к ' + DATIVE[master];
    lb.book.dataset.master = master;
    lb.prev.disabled = index === 0;
    lb.next.disabled = index === list.length - 1;
    lb.count.textContent = (index + 1) + ' из ' + list.length;
  }

  function open(btn) {
    list = Array.from(grid.querySelectorAll('.work:not([hidden]) .work-open'));
    show(Math.max(0, list.indexOf(btn)));
    document.documentElement.classList.add('is-locked');
    box.showModal();
    lb.close.focus();
  }

  grid.addEventListener('click', (e) => {
    const btn = e.target.closest('.work-open');
    if (btn) open(btn);
  });

  // Esc закрывает dialog сам; здесь только снимаем блокировку прокрутки
  box.addEventListener('close', () => document.documentElement.classList.remove('is-locked'));
  lb.close.addEventListener('click', () => box.close());

  // Клик по тёмному фону (мимо фото и кнопок) — закрыть
  box.addEventListener('click', (e) => {
    if (e.target === box || e.target.classList.contains('lightbox-inner')) box.close();
  });

  lb.prev.addEventListener('click', () => { if (index > 0) show(index - 1); });
  lb.next.addEventListener('click', () => { if (index < list.length - 1) show(index + 1); });

  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' && index > 0) show(index - 1);
    if (e.key === 'ArrowRight' && index < list.length - 1) show(index + 1);
  });

  // Свайп влево/вправо по фото на телефоне
  let touchX = null;
  lb.img.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  lb.img.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (dx < -50 && index < list.length - 1) show(index + 1);
    if (dx > 50 && index > 0) show(index - 1);
  });

  // «Записаться к Данияру»: закрываем лайтбокс и передаём мастера в онлайн-запись
  lb.book.addEventListener('click', () => {
    const master = lb.book.dataset.master;
    box.close();
    // Ждём кадр: браузер вернёт фокус на фото, и только потом листаем к записи
    requestAnimationFrame(() => {
      document.dispatchEvent(new CustomEvent('bb:book-master', { detail: { master: master } }));
    });
  });
})();
